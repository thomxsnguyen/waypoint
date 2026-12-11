resource "aws_cloudwatch_log_metric_filter" "failure" {
  name           = "${var.name}-job-failures"
  log_group_name = aws_cloudwatch_log_group.task["worker"].name
  pattern        = "{ $.msg = \"job outcome\" && $.status = \"failed\" }"
  metric_transformation {
    name      = "JobFailures"
    namespace = var.name
    value     = "1"
  }
}
resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = var.name
  dashboard_body = jsonencode({ widgets = [for i, widget in [
    { title = "API latency, p95 seconds", stat = "p95", metrics = [["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", aws_lb.main.arn_suffix]] },
    { title = "Healthy API targets", stat = "Minimum", metrics = [["AWS/ApplicationELB", "HealthyHostCount", "LoadBalancer", aws_lb.main.arn_suffix, "TargetGroup", aws_lb_target_group.api.arn_suffix]] },
    { title = "Queued and dead-letter messages", stat = "Maximum", metrics = [for queue in [aws_sqs_queue.jobs, aws_sqs_queue.dead] : ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", queue.name]] },
    { title = "Failed jobs", stat = "Sum", metrics = [[var.name, "JobFailures"]] }
  ] : { type = "metric", x = (i % 2) * 12, y = floor(i / 2) * 6, width = 12, height = 6, properties = merge(widget, { region = data.aws_region.current.name, period = 60 }) }] })
}

variable "alarm_topic_arns" {
  description = "Optional SNS topics for alarm and recovery notifications."
  type        = list(string)
  default     = []
}

resource "aws_cloudwatch_metric_alarm" "no_healthy_api" {
  alarm_name          = "${var.name}-no-healthy-api"
  alarm_description   = "All API targets are unhealthy or target health metrics have stopped. Inspect ECS service events and /health dependencies."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = { LoadBalancer = aws_lb.main.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = var.alarm_topic_arns
  ok_actions          = var.alarm_topic_arns
}

resource "aws_cloudwatch_metric_alarm" "queue" {
  for_each = {
    oldest_job  = { queue = aws_sqs_queue.jobs.name, metric = "ApproximateAgeOfOldestMessage", threshold = 300, periods = 2 }
    dead_letter = { queue = aws_sqs_queue.dead.name, metric = "ApproximateNumberOfMessagesVisible", threshold = 1, periods = 1 }
  }
  alarm_name          = "${var.name}-${each.key}"
  namespace           = "AWS/SQS"
  metric_name         = each.value.metric
  dimensions          = { QueueName = each.value.queue }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = each.value.periods
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = each.value.threshold
  treat_missing_data  = "notBreaching"
  alarm_actions       = var.alarm_topic_arns
  ok_actions          = var.alarm_topic_arns
}
