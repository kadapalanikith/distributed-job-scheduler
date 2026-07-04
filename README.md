# Antigravity: Distributed Job Scheduler

A production-inspired, fault-tolerant distributed background job scheduling platform designed for reliable execution of asynchronous workloads across multiple worker processes.

---

## 1. System Architecture

The architecture uses a central PostgreSQL database coordinate state transitions. Workers poll the database concurrently and claim execution rights using row-level locking.

```mermaid
graph TD
    Client[Web Dashboard / REST API Clients] -->|Ingests Jobs / Manages Queues| API[REST API Service Node.js]
    API -->|Read/Write Operations| DB[(PostgreSQL Database)]
    
    subgraph Worker Pool
        Worker1[Worker Daemon 1] -->|Atomic Polling & Claim / Heartbeat| DB
        Worker2[Worker Daemon 2] -->|Atomic Polling & Claim / Heartbeat| DB
        WorkerN[Worker Daemon N] -->|Atomic Polling & Claim / Heartbeat| DB
    end
```

---

## 2. Technology Stack
*   **Database**: PostgreSQL 13+ (Required for `FOR UPDATE SKIP LOCKED` atomic row locking)
*   **Backend**: Node.js (v18+) + TypeScript + Express
*   **Database ORM**: Prisma Client
*   **Frontend**: Next.js (React v18) + TailwindCSS + Lucide Icons + Recharts
*   **Workload Simulation**: Cron expressions parsed dynamically using `cron-parser`

---

## 3. Database Design & Entity Relationship

The database schema manages multi-tenancy and the background state machines. A detailed database ER model and DDL schema are available in the [design_decisions.md](design_decisions.md) document.

---

## 4. Quick Start & Setup Instructions

### Prerequisites
*   Node.js (v18.x or later)
*   PostgreSQL running locally or on a cloud instance

### Step 1: Set Up Backend Database & Migrations
1. Navigate into the backend directory:
   ```bash
   cd backend
   ```
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Configure the environment:
   Create/inspect the `.env` file (see `.env.example` as reference) and set your database url and JWT secret:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/job_scheduler?schema=public"
   JWT_SECRET="super-secret-jwt-signing-key-for-local-development"
   PORT=4000
   ```
4. Run Prisma migrations to initialize the PostgreSQL schema and create tables:
   ```bash
   npx prisma migrate dev --name init
   ```
5. Generate the Prisma Client types:
   ```bash
   npx prisma generate
   ```

### Step 2: Run the API Server
Start the Express API gateway:
```bash
npm run dev
```
The server will start listening on port `4000` (e.g. `http://localhost:4000`).

### Step 3: Run the Worker Concurrency Engine
Start a worker daemon process:
```bash
npx ts-node src/worker.ts
```
*(You can launch multiple separate terminals running this command to simulate a distributed, multi-worker pool processing jobs in parallel)*

---

### Step 4: Run the Web Dashboard
1. Open a new terminal window and navigate to the frontend directory:
   ```bash
   cd frontend
   ```
2. Install npm dependencies:
   ```bash
   npm install
   ```
3. Run the Next.js development server:
   ```bash
   npm run dev
   ```
4. Open your browser and go to `http://localhost:3000`.
5. On the first launch, register a new account on the `/signup` page. This will automatically set up a default project organization so you can start creating queues right away.

---

## 5. Running the Automated Integration Tests

A comprehensive integration test suite verifies the core concurrency limits, atomic locking guarantees, and backoff retry engine:
1. Navigate to the `backend` directory:
   ```bash
   cd backend
   ```
2. Execute the test command:
   ```bash
   npm run test
   ```
The test script runs three integration cycles:
*   **Atomic Claiming (`SKIP LOCKED`)**: Spawns multiple concurrent claim transactions in parallel to verify that every job is locked by exactly one worker, preventing duplicate processing.
*   **Concurrency Limits**: Claims up to the queue's max capacity and asserts that subsequent claim attempts return `null`, indicating that the queue's concurrency boundary is preserved.
*   **Exponential Retry Backoffs & DLQ Routing**: Enqueues a failing task, verifies the recalculation of the next retry timestamp, and confirms that it is routed to the Dead Letter Queue (DLQ) when the max attempt limit is exceeded.
