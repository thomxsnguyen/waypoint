mock_provider "aws" {}

variables {
  vpc_id                  = "vpc-0123456789abcdef0"
  public_subnets          = ["subnet-00000000000000001", "subnet-00000000000000002"]
  private_subnets         = ["subnet-00000000000000003", "subnet-00000000000000004"]
  database_security_group = "sg-0123456789abcdef0"
  image                   = "123456789012.dkr.ecr.us-east-1.amazonaws.com/waypoint:test"
  certificate_arn         = "arn:aws:acm:us-east-1:123456789012:certificate/12345678-1234-1234-1234-123456789012"
  cors_origin             = "https://waypoint.example"
  auth_issuer             = "https://auth.example"
  secret_arns             = { DATABASE_URL = "arn:aws:secretsmanager:us-east-1:123456789012:secret:db-abcdef", CLERK_SECRET_KEY = "arn:aws:secretsmanager:us-east-1:123456789012:secret:clerk-abcdef" }
}
run "independent_capacity_and_recovery" {
  command = plan
  variables { worker_count = 3 }
  assert {
    condition     = aws_ecs_service.service["api"].desired_count == 2 && aws_ecs_service.service["worker"].desired_count == 3
    error_message = "Worker capacity must scale independently of the redundant API replicas."
  }
  assert {
    condition     = length(aws_ecs_service.service["api"].load_balancer) == 1 && length(aws_ecs_service.service["worker"].load_balancer) == 0
    error_message = "Only the HTTP API should receive ALB traffic."
  }
  assert {
    condition     = aws_lb_listener.https.protocol == "HTTPS" && aws_lb_target_group.api.health_check[0].path == "/health"
    error_message = "The API requires TLS ingress and application health checks."
  }
  assert {
    condition     = aws_sqs_queue.jobs.visibility_timeout_seconds > 60 && aws_elasticache_replication_group.main.automatic_failover_enabled
    error_message = "Queue visibility must cover a worker attempt and shared quotas need cache failover."
  }
}
