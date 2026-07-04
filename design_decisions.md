# Design Decisions & Database Schema Specification

This document presents the architecture, schema normalization strategy, indexes, and concurrency mechanisms for the **Distributed Job Scheduler**.

---

## 1. Entity Relationship (ER) Diagram

Below is the entity relationship diagram for the database entities, illustrating their relationships and cardinalities.

```mermaid
erDiagram
    User {
        uuid id PK
        string email UK
        string password_hash
        string first_name
        string last_name
        timestamp created_at
        timestamp updated_at
    }

    Organization {
        uuid id PK
        string name
        timestamp created_at
        timestamp updated_at
    }

    OrganizationMember {
        uuid organization_id PK, FK
        uuid user_id PK, FK
        string role
        timestamp created_at
    }

    Project {
        uuid id PK
        uuid organization_id FK
        string name
        string description
        timestamp created_at
        timestamp updated_at
    }

    Queue {
        uuid id PK
        uuid project_id FK
        string name
        int max_concurrency
        string status
        timestamp created_at
        timestamp updated_at
    }

    RetryPolicy {
        uuid id PK
        uuid queue_id FK, UK
        string strategy
        int max_retries
        int base_delay_ms
        int max_delay_ms
        timestamp created_at
        timestamp updated_at
    }

    Worker {
        uuid id PK
        string name
        string status
        timestamp last_heartbeat
        timestamp created_at
        timestamp updated_at
    }

    WorkerHeartbeat {
        uuid id PK
        uuid worker_id FK
        string status
        jsonb details
        timestamp timestamp
    }

    Job {
        uuid id PK
        uuid queue_id FK
        uuid locked_by_id FK
        string status
        jsonb payload
        jsonb metadata
        int priority
        timestamp run_at
        timestamp locked_at
        timestamp expires_at
        int attempt_count
        int max_attempts
        uuid batch_id
        timestamp created_at
        timestamp updated_at
    }

    JobExecution {
        uuid id PK
        uuid job_id FK
        uuid worker_id FK
        string status
        string error_message
        int duration_ms
        timestamp started_at
        timestamp completed_at
    }

    JobLog {
        uuid id PK
        uuid execution_id FK
        string log_level
        text message
        timestamp timestamp
    }

    ScheduledJob {
        uuid id PK
        uuid queue_id FK
        string name
        string cron_expression
        jsonb payload
        int priority
        boolean active
        timestamp last_run_at
        timestamp next_run_at
        timestamp created_at
        timestamp updated_at
    }

    DeadLetterQueue {
        uuid id PK
        uuid queue_id FK
        uuid original_job_id
        jsonb payload
        jsonb metadata
        text error_message
        timestamp failed_at
    }

    User ||--o{ OrganizationMember : "belongs to"
    Organization ||--o{ OrganizationMember : "contains"
    Organization ||--o{ Project : "owns"
    Project ||--o{ Queue : "defines"
    Queue ||--o| RetryPolicy : "specifies"
    Queue ||--o{ Job : "enqueues"
    Queue ||--o{ ScheduledJob : "triggers"
    Queue ||--o{ DeadLetterQueue : "stores failures"
    Job ||--o{ JobExecution : "attempts"
    Worker ||--o{ Job : "locks"
    Worker ||--o{ WorkerHeartbeat : "reports"
    Worker ||--o{ JobExecution : "executes"
    JobExecution ||--o{ JobLog : "writes"
```

---

## 2. PostgreSQL DDL Schema

Below is the initial DDL script containing structural definitions, composite indexes, foreign keys, and cascading behaviors.

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enum Definitions
CREATE TYPE "org_role" AS ENUM ('ADMIN', 'MEMBER');
CREATE TYPE "queue_status" AS ENUM ('ACTIVE', 'PAUSED');
CREATE TYPE "retry_strategy" AS ENUM ('FIXED', 'LINEAR', 'EXPONENTIAL');
CREATE TYPE "job_status" AS ENUM ('QUEUED', 'CLAIMED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "execution_status" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');
CREATE TYPE "worker_status" AS ENUM ('ACTIVE', 'INACTIVE', 'DRAINING');
CREATE TYPE "log_level" AS ENUM ('INFO', 'WARN', 'ERROR');

-- Users Table
CREATE TABLE "users" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "email" VARCHAR(255) UNIQUE NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "first_name" VARCHAR(100),
    "last_name" VARCHAR(100),
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Organizations Table
CREATE TABLE "organizations" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "name" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Organization Members Table
CREATE TABLE "organization_members" (
    "organization_id" UUID REFERENCES "organizations"("id") ON DELETE CASCADE,
    "user_id" UUID REFERENCES "users"("id") ON DELETE CASCADE,
    "role" org_role NOT NULL DEFAULT 'MEMBER',
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("organization_id", "user_id")
);

-- Projects Table
CREATE TABLE "projects" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "organization_id" UUID NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
    "name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uniq_project_name_in_org" UNIQUE ("organization_id", "name")
);

-- Queues Table
CREATE TABLE "queues" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "project_id" UUID NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "name" VARCHAR(255) NOT NULL,
    "max_concurrency" INT NOT NULL DEFAULT 5,
    "status" queue_status NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uniq_queue_name_in_project" UNIQUE ("project_id", "name")
);

-- Retry Policies Table (1:1 with Queues)
CREATE TABLE "retry_policies" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "queue_id" UUID UNIQUE NOT NULL REFERENCES "queues"("id") ON DELETE CASCADE,
    "strategy" retry_strategy NOT NULL DEFAULT 'EXPONENTIAL',
    "max_retries" INT NOT NULL DEFAULT 3,
    "base_delay_ms" INT NOT NULL DEFAULT 1000,
    "max_delay_ms" INT NOT NULL DEFAULT 60000,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Workers Table
CREATE TABLE "workers" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "name" VARCHAR(255) NOT NULL,
    "status" worker_status NOT NULL DEFAULT 'ACTIVE',
    "last_heartbeat" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Worker Heartbeats Table
CREATE TABLE "worker_heartbeats" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "worker_id" UUID NOT NULL REFERENCES "workers"("id") ON DELETE CASCADE,
    "status" worker_status NOT NULL,
    "details" JSONB,
    "timestamp" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Jobs Table
CREATE TABLE "jobs" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "queue_id" UUID NOT NULL REFERENCES "queues"("id") ON DELETE CASCADE,
    "locked_by_id" UUID REFERENCES "workers"("id") ON DELETE SET NULL,
    "status" job_status NOT NULL DEFAULT 'QUEUED',
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "priority" INT NOT NULL DEFAULT 0,
    "run_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMP WITH TIME ZONE,
    "expires_at" TIMESTAMP WITH TIME ZONE,
    "attempt_count" INT NOT NULL DEFAULT 0,
    "max_attempts" INT NOT NULL DEFAULT 3,
    "batch_id" UUID,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Job Executions Table
CREATE TABLE "job_executions" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "job_id" UUID NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
    "worker_id" UUID REFERENCES "workers"("id") ON DELETE SET NULL,
    "status" execution_status NOT NULL,
    "error_message" TEXT,
    "duration_ms" INT,
    "started_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP WITH TIME ZONE
);

-- Job Logs Table
CREATE TABLE "job_logs" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "execution_id" UUID NOT NULL REFERENCES "job_executions"("id") ON DELETE CASCADE,
    "log_level" log_level NOT NULL DEFAULT 'INFO',
    "message" TEXT NOT NULL,
    "timestamp" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Scheduled Jobs Table (Cron Templates)
CREATE TABLE "scheduled_jobs" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "queue_id" UUID NOT NULL REFERENCES "queues"("id") ON DELETE CASCADE,
    "name" VARCHAR(255) NOT NULL,
    "cron_expression" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "priority" INT NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT TRUE,
    "last_run_at" TIMESTAMP WITH TIME ZONE,
    "next_run_at" TIMESTAMP WITH TIME ZONE,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Dead Letter Queue Table (DLQ)
CREATE TABLE "dead_letter_queue" (
    "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "queue_id" UUID NOT NULL REFERENCES "queues"("id") ON DELETE CASCADE,
    "original_job_id" UUID NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "error_message" TEXT,
    "failed_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

---

## 3. Database Indexes

To optimize high-frequency queries, we establish the following indexes:

### A. Polling Optimization
We poll for jobs that are runnable (`run_at <= NOW()`), in state `QUEUED`, ordered by priority (highest first) and creation time (first-in-first-out).
```sql
CREATE INDEX "idx_jobs_poll" ON "jobs" ("queue_id", "status", "run_at", "priority" DESC, "created_at" ASC);
```

### B. Worker/Orphan Job Cleanup
To clean up jobs that were claimed by crashed workers, we regularly look for claimed/running jobs whose leases have expired.
```sql
CREATE INDEX "idx_jobs_lease_expiry" ON "jobs" ("status", "expires_at") WHERE "status" = 'CLAIMED' OR "status" = 'RUNNING';
```

### C. Active Workers Recovery
To locate crashed workers (inactive status or missing heartbeats), we filter workers by last heartbeat.
```sql
CREATE INDEX "idx_workers_heartbeat" ON "workers" ("status", "last_heartbeat");
```

### D. Scheduled Jobs triggers
To fetch cron configurations ready to spawn jobs.
```sql
CREATE INDEX "idx_scheduled_jobs_trigger" ON "scheduled_jobs" ("active", "next_run_at") WHERE "active" = TRUE;
```

### E. Logging and Execution Search
For fast UI lookup of executions and logs.
```sql
CREATE INDEX "idx_executions_job_id" ON "job_executions" ("job_id");
CREATE INDEX "idx_logs_execution_id" ON "job_logs" ("execution_id");
```

---

## 4. Design Decisions & Trade-Offs

### 4.1 Normalization and Constraints
- **Multi-Tenancy**: The hierarchy `User -> Org -> Project -> Queue -> Job` isolates resources cleanly. Projects and queues enforce unique names scoped under their respective parents (e.g., `uniq_queue_name_in_project`).
- **Cascade Strategy**:
  - `ON DELETE CASCADE` is set on hierarchical structures (deleting a Project deletes its Queues, Jobs, RetryPolicies, etc.).
  - `ON DELETE SET NULL` is used for `locked_by_id` on Jobs and `worker_id` on JobExecutions. This guarantees that if a worker node is deleted or unregistered, its historical execution logs are preserved for audit.

### 4.2 Atomic Job Claiming (SKIP LOCKED)
In high-throughput distributed systems, multiple workers polling the same database can lead to race conditions where multiple workers try to process the same job. 
- Using standard transactions or pessimistic locking (`SELECT FOR UPDATE`) causes threads to block, creating a serialized bottleneck and reducing database throughput.
- By using `SELECT ... FOR UPDATE SKIP LOCKED`, the PostgreSQL query planner locks matching rows but *skips* any rows that are already locked by other transactions.
- This creates a completely lock-free, lock-skipping polling model.

#### How it works:
1. A transaction opens.
2. The sub-select locks exactly `1` row that is ready and unlocked.
3. If another worker is checking the same table, it ignores this row and grabs the next.
4. The outer query updates the row status to `CLAIMED` and releases the lock at the end of the transaction block.

### 4.3 Clean Queue Scaling vs. Main Table Growth
- When jobs complete successfully, they can clutter the `jobs` table, slowing down polling query index trees.
- We resolve this by:
  1. Designing a **Dead Letter Queue (DLQ)** table for terminal failures to keep them isolated from primary queue indices.
  2. In Phase 3, we can introduce optional archival/deletion policies for completed jobs, transferring execution details to `JobExecution` and freeing the active `Job` table.
