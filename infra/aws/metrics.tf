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
