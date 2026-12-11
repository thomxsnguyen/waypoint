# Distributed Waypoint

Run the local stack with the Clerk, database, and Google settings from the main README. The distributed overlay requires Docker Compose 2.24.4 or later.

```sh
docker compose -f compose.yaml -f compose.distributed.yaml up --build
```

Open a trip and select **Background planning**. Generate itinerary spreads unscheduled saved places across empty days. Optimize walking route applies a feasible single-day schedule between 09:00 and 18:00, keeping existing start times fixed. The interactive planner still offers previews, alternate modes and custom constraints. Gmail import adds one reservation to the organizer using the selected message subject and the date and category supplied by the traveler.

For Gmail, enable the Gmail API for your Google OAuth app, configure the Google connection in Clerk with the additional scope `https://www.googleapis.com/auth/gmail.metadata`, and have the traveler connect or reauthorize their account. The import takes a Gmail API message ID from that account. A Gmail conversation ID can identify a different resource. The worker fetches only Subject metadata. Queue messages contain a job UUID. Tokens and email bodies are never written into the job table.

NGINX distributes API traffic on localhost:8080 across two replicas. Approvals live in PostgreSQL, and Redis enforces shared request and provider quotas. Redis matrix caching is opt-in using a duration such as `ROUTE_CACHE_TTL=5m` only when your routing provider agreement permits storage. The default is 0. Keys include ordered place IDs, travel mode, and exact departures. [Google Routes policies](https://developers.google.com/maps/documentation/routes/policies)

## Delivery and recovery

The authenticated POST to `/api/v1/trips/{trip}/jobs` accepts a client-generated UUID in `request_id` and returns HTTP 202 after PostgreSQL commits. Reusing the same ID and input returns the original job ID. GET on that path lists the most recent 50 jobs. Each worker also dispatches pending rows to the queue using PostgreSQL row locks. After a successful publish, an unfinished row becomes eligible for reconciliation in ten minutes. SQS redelivery normally retries sooner.

A worker locks the job and trip, performs the change, and commits the result and job status together. A crash before commit rolls back both. A crash after commit can cause another delivery, which observes completion and acknowledges without changing the trip. Interrupted external reads can repeat. A single trip's mutations serialize while the worker runs, including provider calls. Work has a 30-second timeout. Transient application failures retry up to five recorded attempts. Invalid input and exhausted jobs appear as failed in the UI. Repeatedly unacknowledged deliveries can reach the dead-letter queue.

## AWS deployment

The Terraform module in `infra/aws` provisions an HTTPS Application Load Balancer, two Fargate API tasks, one independent worker task, ElastiCache for Redis, SQS and its dead-letter queue, IAM roles, CloudWatch logs, and a dashboard. Supply an existing VPC with two public and two private subnets across availability zones, outbound connectivity for tasks, PostgreSQL with its security group, a regional ACM certificate, and an ECR backend image built for linux/amd64. The frontend can use its existing host.

Set the AWS region and credentials in the normal provider environment. Provide these Terraform inputs in a local tfvars file.

```hcl
vpc_id                  = "vpc-..."
public_subnets          = ["subnet-...", "subnet-..."]
private_subnets         = ["subnet-...", "subnet-..."]
database_security_group = "sg-..."
certificate_arn         = "arn:aws:acm:REGION:ACCOUNT:certificate/ID"
image                   = "ACCOUNT.dkr.ecr.REGION.amazonaws.com/waypoint@sha256:DIGEST"
cors_origin             = "https://waypoint.example.com"
auth_issuer             = "https://your-clerk-issuer.example.com"
secret_arns = {
  DATABASE_URL             = "arn:aws:secretsmanager:REGION:ACCOUNT:secret:..."
  CLERK_SECRET_KEY         = "arn:aws:secretsmanager:REGION:ACCOUNT:secret:..."
  GOOGLE_MAPS_SERVER_API_KEY = "arn:aws:secretsmanager:REGION:ACCOUNT:secret:..."
  GOOGLE_ROUTES_SERVER_API_KEY = "arn:aws:secretsmanager:REGION:ACCOUNT:secret:..."
}
```

Each secret holds the complete corresponding environment value. The default execution role supports Secrets Manager's AWS-managed encryption key. Custom KMS keys require a decrypt grant. Use a TLS database URL. Run `terraform init`, `terraform validate`, and `terraform plan` in the module directory. Applying the reviewed plan creates billable infrastructure. Point your API DNS name at the ALB and build the web client with that HTTPS origin as NEXT_PUBLIC_API_BASE_URL.

The CloudWatch dashboard shows ALB p95 target latency, minimum healthy API target count, queue depth, dead-letter depth and terminal job failures. Search worker logs by job_id and API logs by request_id. Health checks exercise PostgreSQL and configured Redis connectivity. Set worker_count to scale worker tasks independently of the two API tasks. To test failover, stop an API task after creating a preview and apply it through the surviving task. To test recovery, stop a worker during a job, allow the queue visibility timeout to expire, and compare the resulting activities and job record.
