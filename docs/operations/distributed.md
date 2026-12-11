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

### Why these boundaries exist

The API handles authentication, ownership and interactive edits. Background generation, optimization and Gmail imports share the same trip model but can outlive a browser request. Running the worker as a separate process allows independent restarts and capacity while reusing the existing Go domain logic and PostgreSQL transactions.

The job row also serves as the outbox. Writing it before returning HTTP 202 closes the gap between accepting a request and publishing it to SQS. Publication can happen twice if a dispatcher exits after sending. The worker obtains a row lock and checks the committed status on every delivery. This choice costs a database transaction per delivery and keeps correctness independent of which worker receives a message.

Trip-level locking gives generation and route changes a consistent itinerary. Provider calls inside that transaction can delay another edit to the same trip. If staging traces show trip-lock waits dominating interactive latency, move provider reads outside the write transaction and validate a versioned itinerary snapshot before commit. Jobs for other trips can already run concurrently.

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

## Investigating a staging incident

| Signal | First check | Recovery check |
| --- | --- | --- |
| No healthy API targets for two minutes | Inspect ALB target health and ECS service events. Query API logs for startup, database, or Redis errors. ECS uses deployment circuit breakers and rolls a failed rollout back when a previously completed deployment exists. | Confirm both targets become healthy and finish an authenticated trip read. |
| Oldest SQS message at least five minutes old for two samples | Compare running worker count with desired count. Look for queue receive errors, provider failures, and blocked PostgreSQL transactions. Increasing workers helps only when jobs can progress independently. | Confirm oldest-message age falls and recent jobs reach completion. |
| A visible dead-letter message | Read its job UUID and inspect job status, attempts and worker logs. A completed row can coexist with a stale delivery. Check for malformed messages or infrastructure failures before redrive. | Confirm the affected trip's expected activity count and the terminal status of the original job. |

CloudWatch records alarm state by default. Supply existing SNS topic ARNs in `alarm_topic_arns` to route both alarms and recovery notifications. These thresholds are initial staging settings. The oldest-message alarm measures time in SQS. A PostgreSQL job awaiting its first successful publication is visible in the jobs table and dispatcher logs.

## Promoting a backend release

1. Run the Go race suite with PostgreSQL and Redis, the infrastructure recovery drill, and the Terraform tests. CI runs these checks on pushes and pull requests. For the mocked AWS plan tests use Terraform 1.7 or newer. CI pins 1.12.2.
2. Build the backend from the reviewed commit and publish it to the staging ECR repository. Both ECS services run this image. Record its digest in the release inputs so the same build can be redeployed.
3. Set `image` to the digest-qualified reference. Review a saved Terraform plan, including changes to task roles, ingress, replica counts and persistent resources. Apply the reviewed plan to the staging workspace. Point the API hostname covered by the certificate at the ALB.
4. Wait for both API targets to pass health checks and the worker service to stabilize. Use a staging traveler account to generate an itinerary from saved places. Follow the submission's request ID to its job ID in the API logs, then check the worker outcome, end-to-end job age and persisted activities. Exercise Gmail with a consenting test account.
5. For an application regression after rollout, set `image` to the previous verified digest and review a new Terraform plan. ECS rollback changes the tasks. Schema changes and durable job rows survive a task rollback, so check schema compatibility before reverting the binary. Use a forward repair migration when needed.

For example, with the staging AWS identity active, REGION set, and ECR_REPO set to the full URI of an existing repository:

```sh
registry=${ECR_REPO%%/*}
tag=$(git rev-parse HEAD)
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$registry"
docker buildx build --platform linux/amd64 --push --tag "$ECR_REPO:$tag" backend
aws ecr describe-images --region "$REGION" --repository-name "${ECR_REPO#*/}" \
  --image-ids "imageTag=$tag" --query 'imageDetails[0].imageDigest' --output text
```

Build from a clean checkout of the reviewed commit so the tag identifies the image source. The AWS rollout and a live Gmail import require account-specific staging validation.
