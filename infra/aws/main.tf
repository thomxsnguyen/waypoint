terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}
variable "name" { default = "waypoint" }
variable "vpc_id" { type = string }
variable "public_subnets" { type = list(string) }
variable "private_subnets" { type = list(string) }
variable "image" { type = string }
variable "certificate_arn" { type = string }
variable "cors_origin" { type = string }
variable "auth_issuer" { type = string }
variable "database_security_group" { type = string }
variable "worker_count" {
  description = "Number of independent SQS consumers."
  type        = number
  default     = 1
  validation {
    condition     = var.worker_count >= 1 && floor(var.worker_count) == var.worker_count
    error_message = "Set worker_count to a positive integer."
  }
}
variable "secret_arns" {
  description = "Map of environment names to Secrets Manager ARNs, including DATABASE_URL, CLERK_SECRET_KEY and provider keys."
  type        = map(string)
}
variable "route_cache_ttl" { default = "0" }
data "aws_region" "current" {}
resource "aws_ecs_cluster" "main" { name = var.name }
resource "aws_sqs_queue" "dead" { name = "${var.name}-dead" }
resource "aws_sqs_queue" "jobs" {
  name                       = "${var.name}-jobs"
  visibility_timeout_seconds = 90
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.dead.arn, maxReceiveCount = 8 })
}
resource "aws_security_group" "lb" {
  name_prefix = "${var.name}-lb"
  vpc_id      = var.vpc_id
}
resource "aws_security_group" "tasks" {
  name_prefix = "${var.name}-tasks"
  vpc_id      = var.vpc_id
}
resource "aws_security_group" "redis" {
  name_prefix = "${var.name}-redis"
  vpc_id      = var.vpc_id
}
resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.lb.id
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
  cidr_ipv4         = "0.0.0.0/0"
}
resource "aws_vpc_security_group_egress_rule" "alb_api" {
  security_group_id            = aws_security_group.lb.id
  referenced_security_group_id = aws_security_group.tasks.id
  from_port                    = 8080
  to_port                      = 8080
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "api" {
  security_group_id            = aws_security_group.tasks.id
  referenced_security_group_id = aws_security_group.lb.id
  from_port                    = 8080
  to_port                      = 8080
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "tasks" {
  security_group_id = aws_security_group.tasks.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}
resource "aws_vpc_security_group_ingress_rule" "redis" {
  security_group_id            = aws_security_group.redis.id
  referenced_security_group_id = aws_security_group.tasks.id
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "db" {
  security_group_id            = var.database_security_group
  referenced_security_group_id = aws_security_group.tasks.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}
resource "aws_elasticache_subnet_group" "main" {
  name       = var.name
  subnet_ids = var.private_subnets
}
resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = var.name
  description                = "Shared Waypoint quotas and optional route cache"
  engine                     = "redis"
  node_type                  = "cache.t4g.micro"
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  multi_az_enabled           = true
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.redis.id]
}
resource "aws_lb" "main" {
  name            = var.name
  subnets         = var.public_subnets
  security_groups = [aws_security_group.lb.id]
}
resource "aws_lb_target_group" "api" {
  name_prefix = "wpapi"
  port        = 8080
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = var.vpc_id
  health_check { path = "/health" }
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = var.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}
locals {
  roles = toset(["api", "worker"])
  trust = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs-tasks.amazonaws.com" } }] })
}
resource "aws_iam_role" "execution" {
  name_prefix        = "${var.name}-exec"
  assume_role_policy = local.trust
}
resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "secrets" {
  role   = aws_iam_role.execution.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = values(var.secret_arns) }] })
}
resource "aws_iam_role" "task" {
  for_each           = local.roles
  name_prefix        = "${var.name}-${each.key}"
  assume_role_policy = local.trust
}
resource "aws_iam_role_policy" "queue" {
  role   = aws_iam_role.task["worker"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage"], Resource = aws_sqs_queue.jobs.arn }] })
}
resource "aws_cloudwatch_log_group" "task" {
  for_each          = local.roles
  name              = "/ecs/${var.name}/${each.key}"
  retention_in_days = 14
}
resource "aws_ecs_task_definition" "task" {
  for_each                 = local.roles
  family                   = "${var.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task[each.key].arn
  container_definitions = jsonencode([{
    name             = each.key, image = var.image, essential = true,
    portMappings     = each.key == "api" ? [{ containerPort = 8080 }] : [],
    environment      = [for k, v in { WAYPOINT_ROLE = each.key, SQS_QUEUE_URL = aws_sqs_queue.jobs.url, CORS_ALLOWED_ORIGIN = var.cors_origin, AUTH_ISSUER = var.auth_issuer, REDIS_URL = "rediss://${aws_elasticache_replication_group.main.primary_endpoint_address}:6379", ROUTE_CACHE_TTL = var.route_cache_ttl } : { name = k, value = v }],
    secrets          = [for k, v in var.secret_arns : { name = k, valueFrom = v }],
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = aws_cloudwatch_log_group.task[each.key].name, "awslogs-region" = data.aws_region.current.name, "awslogs-stream-prefix" = each.key } }
  }])
}
resource "aws_ecs_service" "service" {
  for_each        = local.roles
  name            = each.key
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.task[each.key].arn
  desired_count   = each.key == "api" ? 2 : var.worker_count
  launch_type     = "FARGATE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets         = var.private_subnets
    security_groups = [aws_security_group.tasks.id]
  }
  dynamic "load_balancer" {
    for_each = each.key == "api" ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.api.arn
      container_name   = "api"
      container_port   = 8080
    }
  }
  depends_on = [aws_lb_listener.https, aws_iam_role_policy.secrets, aws_iam_role_policy_attachment.execution, aws_vpc_security_group_ingress_rule.db]
}
output "alb_hostname" { value = aws_lb.main.dns_name }
