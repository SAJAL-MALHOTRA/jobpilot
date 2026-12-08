// Deterministic Role-Specific Technical Interview Prep Engine.
// Zero LLM hallucination: maps real job stack requirements against the candidate's
// resume to construct gap-targeted grill questions, core stack defense drills, and
// context-anchored founder/CTO questions directly from the live posting.

import type { CandidateResume, RealJob } from '../types';
import { extractSkillsFromText } from './resumeDetector';

export interface PrepQuestion {
  id: string;
  code: string; // e.g. "GAP-01" or "CORE-02"
  skill: string;
  category: 'gap_grill' | 'core_defense' | 'system_design';
  difficulty: 'Mid' | 'Senior' | 'Staff';
  prompt: string;
  whatTheyTest: string;
  strongAnswerPoints: string[];
  redFlag: string;
}

export interface FounderQuestion {
  topic: string;
  question: string;
  whyItWorks: string;
}

export interface InterviewDossier {
  job: RealJob;
  gapQuestions: PrepQuestion[];
  coreQuestions: PrepQuestion[];
  founderQuestions: FounderQuestion[];
  estimatedPrepHours: number;
}

export interface JobSkillBreakdown {
  jobSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
}

interface QuestionTemplate {
  id: string;
  skill: string;
  difficulty: 'Mid' | 'Senior' | 'Staff';
  prompt: string;
  whatTheyTest: string;
  strongAnswerPoints: [string, string, string];
  redFlag: string;
}

interface DomainQuestionPair {
  gap: QuestionTemplate;
  core: QuestionTemplate;
}

const DOMAIN_QUESTION_BANK: Record<string, DomainQuestionPair> = {
  Python: {
    gap: {
      id: 'py-gap-concurrency',
      skill: 'Python',
      difficulty: 'Senior',
      prompt:
        'A Python service mixes async HTTP calls with heavy JSON/PDF parsing inside the same worker and p95 latency spikes from 40ms to 3.2s under moderate load. How do you explain the root cause and redesign the concurrency boundary?',
      whatTheyTest:
        'Whether you understand the GIL, event-loop starvation, and when to use asyncio vs process pools instead of throwing threads at every Python bottleneck.',
      strongAnswerPoints: [
        'Explain that CPU-bound parsing blocks the single asyncio event loop thread, stalling all concurrent coroutines waiting on I/O.',
        'Separate I/O-bound concurrency (asyncio) from CPU-bound execution using ProcessPoolExecutor, dedicated Celery/RQ workers, or native C/Rust extensions that release the GIL.',
        'Verify with py-spy or asyncio slow-callback debug telemetry (`PYTHONASYNCIODEBUG=1`) before tuning worker counts or adding hardware.',
      ],
      redFlag:
        'Saying "just wrap the synchronous parser in `async def`" or claiming Python threads run CPU-bound bytecode in parallel across cores.',
    },
    core: {
      id: 'py-core-memory-lifecycle',
      skill: 'Python',
      difficulty: 'Staff',
      prompt:
        'Your pre-forked Gunicorn Python workers start at 180MB RSS each and climb steadily to 1.4GB over 12 hours before getting OOMKilled, even though object counts in your app look flat. How do you isolate and fix this in production?',
      whatTheyTest:
        'Deep runtime internals: copy-on-write invalidation from refcounts, pymalloc arena fragmentation, cyclic references, and production profiling without halting traffic.',
      strongAnswerPoints: [
        'Check copy-on-write page invalidation caused by Python refcount mutations after `fork()` and mitigate with `gc.freeze()` after preloading shared read-only objects.',
        'Compare `tracemalloc` snapshots across request windows to distinguish Python heap leaks (unbounded caches, closure/logger references) from native allocator fragmentation in C extensions or glibc.',
        'Isolate allocator retention by testing `MALLOC_ARENA_MAX=2` or jemalloc, and enforce bounded `max_requests` with jitter as a safety net while fixing the true leak.',
      ],
      redFlag:
        'Claiming "Python has garbage collection so memory leaks are impossible" or blindly increasing container memory limits without profiling.',
    },
  },

  TypeScript: {
    gap: {
      id: 'ts-gap-runtime-boundaries',
      skill: 'TypeScript',
      difficulty: 'Mid',
      prompt:
        'A TypeScript frontend and Node API share response interfaces, yet production crashes with `Cannot read properties of undefined` after a backend deploy. Why did strict TypeScript fail to catch it, and how do you eliminate this class of bug?',
      whatTheyTest:
        'Mental model of compile-time erasure vs runtime validation, plus practical discipline around `unknown`, discriminated unions, and contract testing.',
      strongAnswerPoints: [
        'Point out that TypeScript types are erased at compile time; `res.json() as UserResponse` silently trusts untrusted network payloads with zero runtime checks.',
        'Validate boundary payloads at runtime with Zod/Valibot or generated OpenAPI/tRPC schemas so invalid wire shapes fail explicitly with structured telemetry.',
        'Model API/UI state as discriminated unions (e.g. `status: "loading" | "error" | "ready"`) with `never` exhaustiveness checks and `noUncheckedIndexedAccess` enabled.',
      ],
      redFlag:
        'Suggesting adding more optional chaining (`?.`) everywhere or casting through `as unknown as T` to silence compiler errors.',
    },
    core: {
      id: 'ts-core-monorepo-scale',
      skill: 'TypeScript',
      difficulty: 'Staff',
      prompt:
        'Type-checking in a 350k-LOC TypeScript monorepo has crept past 95 seconds in CI and IDE hover types lag by 6+ seconds. Walk through how you profile and cut type-check latency without sacrificing strictness.',
      whatTheyTest:
        'Real compiler diagnostics and type-system cost awareness rather than blindly turning off strict checks.',
      strongAnswerPoints: [
        'Run `tsc --extendedDiagnostics` and `--generateTrace` (inspected with `@typescript/analyze-trace`) to pinpoint exact files and deeply recursive conditional types causing exponential instantiations.',
        'Split the monolith into composite project references (`tsc -b`) with explicit return types on exported functions (`isolatedDeclarations`-friendly boundaries) so inference does not cascade across packages.',
        'Replace massive union intersections and deeply nested ORM/schema inferred types with named interfaces and simpler generic constraints.',
      ],
      redFlag:
        'Recommending `skipLibCheck: true` as the whole fix or proposing disabling `strictNullChecks` to speed up builds.',
    },
  },

  JavaScript: {
    gap: {
      id: 'js-gap-event-loop-leaks',
      skill: 'JavaScript',
      difficulty: 'Senior',
      prompt:
        'A real-time browser dashboard becomes completely unresponsive to clicks during WebSocket bursts, and after 20 minutes the tab consumes 2GB of RAM. Walk through how microtasks and closures cause both failures.',
      whatTheyTest:
        'Concrete mastery of the JS event loop (microtasks vs macrotasks vs rAF paint) and heap retention debugging.',
      strongAnswerPoints: [
        'Explain that recursively queued microtasks (`Promise.then`) drain completely before the browser can run animation frames or input handlers, starving the main thread.',
        'Batch incoming WebSocket updates per animation frame (`requestAnimationFrame`) or ring-buffer state updates so DOM commits stay within a 16ms frame budget.',
        'Take paired Chrome DevTools heap snapshots (Comparison view) to find detached DOM nodes, uncleaned event listeners, or closures capturing large buffers.',
      ],
      redFlag:
        'Confusing `setTimeout(..., 0)` with Promise microtask ordering, or assuming removing a DOM node automatically frees JS references pointing to it.',
    },
    core: {
      id: 'js-core-runtime-perf',
      skill: 'JavaScript',
      difficulty: 'Senior',
      prompt:
        'A hot client-side data grid transforms 100k records on every filter change and causes 300ms stalls. Beyond generic memoization, what JS engine mechanics and async cancellation patterns do you apply?',
      whatTheyTest:
        'Understanding of V8 object shapes/GC pressure, cooperative cancellation, and worker offloading.',
      strongAnswerPoints: [
        'Keep object shapes monomorphic (initialize consistent property order, avoid `delete` on hot objects) and reduce temporary object/array allocations that trigger frequent V8 minor GC pauses.',
        'Offload heavy indexing/filtering to a Web Worker using transferable `ArrayBuffer`s or structured incremental indexing so the UI thread stays responsive.',
        'Propagate `AbortController` signals across async fetch/compute pipelines so stale in-flight work cancels immediately when the user changes filters.',
      ],
      redFlag:
        'Micro-optimizing `for` vs `.map()` before profiling flamegraphs, or ignoring GC pause time from allocating millions of throwaway closures.',
    },
  },

  Go: {
    gap: {
      id: 'go-gap-concurrency-leaks',
      skill: 'Go',
      difficulty: 'Senior',
      prompt:
        'A Go fan-out API spawns goroutines to query 5 downstream services with a 200ms request timeout. Traffic looks steady, yet goroutine count climbs monotonically until the pod crashes. Diagnose the bug and write the safe pattern.',
      whatTheyTest:
        'Whether you understand channel blocking semantics, goroutine leak traps, and context cancellation discipline in Go.',
      strongAnswerPoints: [
        'Identify the classic leak: when the request context times out and the parent returns early, child goroutines trying to send on an unbuffered result channel block forever.',
        'Fix by either sizing the result channel buffer to the exact worker count or wrapping sends in `select { case ch <- res: case <-ctx.Done(): }` and propagating `ctx` to every downstream I/O call.',
        'Use `errgroup.WithContext` with `SetLimit` for bounded concurrency, verify under `go test -race`, and expose `/debug/pprof/goroutine` metrics for leak alerting.',
      ],
      redFlag:
        'Assuming Go garbage-collects blocked goroutines automatically, or spawning unbounded goroutines per request without backpressure.',
    },
    core: {
      id: 'go-core-gc-p99',
      skill: 'Go',
      difficulty: 'Staff',
      prompt:
        'Your 40k RPS Go gateway hits periodic p99 latency spikes from 8ms to 95ms even though CPU averages 45%. Walk through your profiling methodology to eliminate the tail spikes.',
      whatTheyTest:
        'Production Go performance engineering: escape analysis, GC pacing (`GOMEMLIMIT`), lock contention, and pprof execution traces.',
      strongAnswerPoints: [
        'Capture `pprof` CPU, `alloc_space`, mutex/block profiles, and a short `go tool trace` window during a spike to separate GC assist/mark pauses from mutex contention or scheduler starvation.',
        'Use `go build -gcflags="-m"` to find hot-path heap escapes (interface boxing, slice growth, captured loop closures) and reuse scratch buffers safely via `sync.Pool` without leaking oversized backing arrays.',
        'Configure `GOMEMLIMIT` to match container cgroup memory (with headroom) alongside `GOGC` tuning to prevent GC thrashing or sudden OOM kills.',
      ],
      redFlag:
        'Setting `GOGC=off` in production without understanding memory bounds, or guessing lock hotspots without inspecting execution traces.',
    },
  },

  Rust: {
    gap: {
      id: 'rust-gap-async-ownership',
      skill: 'Rust',
      difficulty: 'Senior',
      prompt:
        'A Tokio-based Rust microservice occasionally deadlocks under load after someone introduced an in-memory cache behind `Arc<Mutex<HashMap<...>>>`. Explain why this happens in async Rust and how you fix it.',
      whatTheyTest:
        'Ownership/concurrency fundamentals in async Rust: `std::sync::Mutex` across `.await`, executor starvation, and `Send` bounds.',
      strongAnswerPoints: [
        'Explain that holding a `std::sync::MutexGuard` across an `.await` point blocks the Tokio worker thread when another task on the same thread tries to acquire the lock, causing executor deadlock.',
        'Keep synchronous critical sections tiny (clone/extract data and explicitly drop the guard before `.await`), use a sharded map (`DashMap`), or switch to an actor task behind a bounded `tokio::sync::mpsc` channel.',
        'Use `tokio::sync::Mutex` only when a lock genuinely must span an I/O await, and document lock ordering to avoid cross-lock inversion.',
      ],
      redFlag:
        'Wrapping everything in `Arc<tokio::sync::Mutex<...>>` by default or reaching for `unsafe` to bypass borrow checker diagnostics.',
    },
    core: {
      id: 'rust-core-zero-copy-tokio',
      skill: 'Rust',
      difficulty: 'Staff',
      prompt:
        'A Rust ingestion proxy processing 200MB/s of framed binary messages sees tail latency climb whenever large payloads arrive. How do you diagnose executor starvation and achieve predictable zero-copy throughput?',
      whatTheyTest:
        'Deep Tokio scheduling internals, backpressure mechanics, and zero-copy buffer management.',
      strongAnswerPoints: [
        'Inspect with `tokio-console` or `perf`/flamegraphs to spot long poll durations (>1ms) where synchronous compression/parsing starves cooperative task scheduling, then offload heavy CPU chunks to `spawn_blocking` or a Rayon pool.',
        'Use `bytes::Bytes` / `BytesMut` with `tokio_util::codec` framing to slice payload frames via refcounted views instead of per-frame `Vec<u8>` clones.',
        'Enforce end-to-end backpressure using bounded channels and explicit per-connection memory budgets so slow consumers cannot exhaust process RAM.',
      ],
      redFlag:
        'Using `tokio::sync::mpsc::unbounded_channel` for ingestion pipelines or allocating new `String`/`Vec` copies on every parser hop.',
    },
  },

  Java: {
    gap: {
      id: 'java-gap-jvm-virtual-threads',
      skill: 'Java',
      difficulty: 'Senior',
      prompt:
        'A team migrates a blocking Spring/Java API to Java 21 Virtual Threads expecting 10x concurrency, but throughput actually drops under heavy database load. What went wrong and how do you diagnose it?',
      whatTheyTest:
        'Real JVM concurrency mechanics: carrier thread pinning, JDBC/connection-pool bottlenecks, and thread-local bloat.',
      strongAnswerPoints: [
        'Check for carrier thread pinning caused by `synchronized` blocks or native calls around blocking I/O (`-Djdk.tracePinnedThreads=full`), replacing them with `ReentrantLock` where needed.',
        'Point out that virtual threads do not expand downstream bottlenecks: an unchanged 20-connection HikariCP pool still serializes DB calls while thousands of waiting virtual threads pile up.',
        'Audit `ThreadLocal` usage (which allocates per virtual thread instead of per pooled platform thread) and migrate request context to `ScopedValue` or bounded concurrency semaphores.',
      ],
      redFlag:
        'Pooling virtual threads inside a fixed `ExecutorService` or assuming virtual threads speed up CPU-bound loops.',
    },
    core: {
      id: 'java-core-gc-latency',
      skill: 'Java',
      difficulty: 'Staff',
      prompt:
        'A latency-sensitive Java service running G1GC sees 450ms stop-the-world pauses every few minutes during peak checkout traffic. Walk through how you diagnose the GC profile and bring p99 under 25ms.',
      whatTheyTest:
        'JVM memory layout, GC log forensics, humongous allocations, and JFR-driven optimization.',
      strongAnswerPoints: [
        'Enable unified GC logging (`-Xlog:gc*`) and Java Flight Recorder (JFR) to check whether pauses stem from evacuation failures, humongous allocations (>50% of a G1 region), or high promotion rates into Old Gen.',
        'Fix the root allocation spikes in code (oversized byte arrays, excessive boxing, unpaginated JSON serialization) before tuning JVM flags.',
        'Evaluate Generational ZGC when sub-10ms pause SLA outweighs modest throughput overhead, and ensure container memory limits leave headroom for metaspace and Netty off-heap direct buffers.',
      ],
      redFlag:
        'Copy-pasting 15 legacy Java 8 CMS flags without reading a single GC log or distinguishing young-gen churn from humongous objects.',
    },
  },

  React: {
    gap: {
      id: 'react-gap-effects-races',
      skill: 'React',
      difficulty: 'Mid',
      prompt:
        'A search-as-you-type React view occasionally flashes results from an older query after the user has already typed a newer query, and triggers duplicate network requests on mount. Explain the root causes and cleanest architecture.',
      whatTheyTest:
        'Understanding of async race conditions in `useEffect`, React StrictMode double-invocation, and derived state vs effect synchronization.',
      strongAnswerPoints: [
        'Identify out-of-order network resolution: an earlier slower response resolves after a faster newer query and calls `setState` unless cancelled via `AbortController` or a cleanup ignore flag.',
        'Note that React StrictMode intentionally mounts/cleans up effects twice in dev to expose missing cleanup — never "fix" it by disabling StrictMode or adding hacky `hasFetched` refs.',
        'Prefer a server-state cache library (TanStack Query / SWR) for request deduplication, cancellation, caching, and race protection, and derive filter UI directly during render instead of chaining `useEffect`s.',
      ],
      redFlag:
        'Silencing exhaustive-deps lint warnings with eslint-disable comments or syncing props into duplicate `useState` inside `useEffect`.',
    },
    core: {
      id: 'react-core-rendering-scale',
      skill: 'React',
      difficulty: 'Senior',
      prompt:
        'An interactive workspace renders 4,000 live-updating rows and drops to 12 FPS whenever a user types in a filter input. Walk through how you profile and restore 60 FPS without rewriting the app.',
      whatTheyTest:
        'React Profiler forensics, state colocation, context cascade elimination, virtualization, and concurrent rendering primitives.',
      strongAnswerPoints: [
        'Profile with React DevTools Flamegraph ("Record why each component rendered") to separate expensive DOM mount volume from wasted re-renders triggered by high-level Context providers.',
        'Virtualize the visible viewport (`@tanstack/react-virtual`) so only ~30 DOM rows exist, and split fast-changing state out of monolithic contexts or use atomic selectors.',
        'Wrap expensive non-urgent filtering updates in `useTransition` / `useDeferredValue` so controlled keystroke updates remain high-priority and never stutter.',
      ],
      redFlag:
        'Blindly wrapping every component in `React.memo` while passing freshly created inline objects/callbacks on every parent render.',
    },
  },

  'Next.js': {
    gap: {
      id: 'nextjs-gap-rsc-boundaries',
      skill: 'Next.js',
      difficulty: 'Senior',
      prompt:
        'After migrating to the Next.js App Router, client JS bundles doubled to 900KB and an internal API token briefly surfaced in client code. How do Server/Client boundaries actually work and how do you enforce safety?',
      whatTheyTest:
        'Practical mastery of RSC module graphs, `"use client"` viral boundaries, and server-only enforcement.',
      strongAnswerPoints: [
        'Explain that `"use client"` defines a network boundary: everything imported inside a Client Component module graph gets bundled for the browser, so leaf interactive widgets should be pushed down while passing Server Components as `children`.',
        'Enforce server-only modules using the `server-only` package and never prefix sensitive env vars with `NEXT_PUBLIC_`, keeping secrets strictly behind Server Components, Route Handlers, or Server Actions.',
        'Use `Suspense` boundaries around slow data fetches so static shell HTML streams immediately rather than blocking TTFB on the slowest query.',
      ],
      redFlag:
        'Putting `"use client"` at the top of `layout.tsx` or assuming Server Actions are automatically authenticated without checking session/authorization inside each action.',
    },
    core: {
      id: 'nextjs-core-caching-herd',
      skill: 'Next.js',
      difficulty: 'Staff',
      prompt:
        'A high-traffic Next.js storefront suffers origin CPU spikes every time an editor publishes a price change, yet some users still see stale prices for 15 minutes. Unpack the caching layers and design an invalidation strategy.',
      whatTheyTest:
        'Exact knowledge of Next.js caching layers (Router Cache, Full Route Cache, Data Cache, CDN) and stampede-safe revalidation.',
      strongAnswerPoints: [
        'Distinguish the four cache layers (CDN/Edge, Full Route Cache, Data Cache, client Router Cache) and verify whether reading `cookies()`/`headers()` accidentally forced dynamic rendering on public pages.',
        'Attach granular `next: { tags: ["product:123"] }` to data fetches and trigger targeted `revalidateTag()` from CMS webhooks instead of flushing whole route trees.',
        'Serve `stale-while-revalidate` at the CDN edge with request coalescing so revalidation happens asynchronously once rather than triggering a thundering herd against Postgres.',
      ],
      redFlag:
        'Adding `export const dynamic = "force-dynamic"` across the entire site to "fix caching bugs", destroying CDN hit rates and database headroom.',
    },
  },

  'Node.js': {
    gap: {
      id: 'node-gap-backpressure-shutdown',
      skill: 'Node.js',
      difficulty: 'Senior',
      prompt:
        'A Node.js export endpoint streams 500MB CSVs from Postgres to S3/clients. Under 30 concurrent downloads, containers OOMKill, and every Kubernetes deploy drops active requests with 502s. Fix both.',
      whatTheyTest:
        'Stream backpressure mechanics, event-loop safety, and proper HTTP keep-alive draining on `SIGTERM`.',
      strongAnswerPoints: [
        'Replace buffering (`res.write` loops ignoring return values or `JSON.stringify` on huge arrays) with `stream.pipeline()` so slow clients exert automatic backpressure upstream to the DB cursor.',
        'Handle `SIGTERM` by marking readiness unhealthy first, stopping new connections (`server.close()`), draining active in-flight requests within the termination grace period, and explicitly closing idle keep-alive sockets.',
        'Audit synchronous CPU traps (large regexes vulnerable to ReDoS, sync crypto/zlib) via event-loop lag histograms (`monitorEventLoopDelay`).',
      ],
      redFlag:
        'Calling `process.exit(0)` immediately inside the `SIGTERM` handler or accumulating full query results in memory before streaming.',
    },
    core: {
      id: 'node-core-rss-leak',
      skill: 'Node.js',
      difficulty: 'Staff',
      prompt:
        'Your Node.js API RSS grows from 250MB to 2GB over 24 hours, yet V8 `heapUsed` stays steady around 220MB. What causes native RSS growth in Node and how do you prove the source?',
      whatTheyTest:
        'Difference between V8 JS heap and off-heap/native allocations (Buffers, C++ addons, glibc fragmentation, TLS sockets).',
      strongAnswerPoints: [
        'Compare `process.memoryUsage()` fields (`rss`, `heapUsed`, `external`, `arrayBuffers`) to determine whether growth is in Buffers/TypedArrays, C++ native addons (sharp, sqlite, OpenSSL), or allocator fragmentation.',
        'Inspect native allocations with `jemalloc` profiling or Linux `smaps`/`pmap`, and check for leaked EventEmitter listeners, unclosed HTTP agents/undici pools, or retained `Buffer` slices keeping large pooled ArrayBuffers alive.',
        'Capture periodic `--heapsnapshot-signal` diffs alongside native allocation counters in staging load tests reproducing real payload shapes.',
      ],
      redFlag:
        'Only increasing `--max-old-space-size` when V8 heap is already flat (which actually makes container OOMKills worse).',
    },
  },

  FastAPI: {
    gap: {
      id: 'fastapi-gap-async-blocking',
      skill: 'FastAPI',
      difficulty: 'Senior',
      prompt:
        'A FastAPI endpoint declared with `async def` calls `requests.post()` and a synchronous SQLAlchemy session. At 40 concurrent users, `/health` starts timing out. Explain the FastAPI execution model and how you fix it.',
      whatTheyTest:
        'How Starlette/FastAPI dispatches `async def` vs plain `def` endpoints and prevents event-loop blockage.',
      strongAnswerPoints: [
        'Explain that `async def` routes run directly on the single asyncio event loop thread, so any blocking I/O freezes every concurrent request including `/health`; plain `def` routes offload to AnyIO’s bounded threadpool.',
        'Either migrate the hot path end-to-end to true async drivers (`httpx.AsyncClient`, `asyncpg`/async SQLAlchemy with shared lifespan clients) or make blocking endpoints plain `def` with explicitly sized threadpool limits.',
        'Reuse a single `httpx.AsyncClient` and DB engine created in the FastAPI `lifespan` context manager instead of instantiating per-request TCP/TLS pools.',
      ],
      redFlag:
        'Creating a fresh `AsyncClient()` or database engine inside every route handler, or thinking `async def` automatically makes synchronous libraries non-blocking.',
    },
    core: {
      id: 'fastapi-core-streaming-pools',
      skill: 'FastAPI',
      difficulty: 'Staff',
      prompt:
        'Your FastAPI service handles both 10ms CRUD endpoints and 25-second SSE LLM streaming responses behind 4 Uvicorn workers. During traffic spikes, Postgres throws `too many clients` and cancelled clients keep burning LLM tokens. Fix the architecture.',
      whatTheyTest:
        'Worker/pool sizing math, long-lived SSE lifecycle management, and disconnect cancellation in ASGI.',
      strongAnswerPoints: [
        'Calculate total DB connections as `pods * workers * (pool_size + max_overflow)` and place PgBouncer in transaction-pooling mode so long-lived streaming endpoints release DB sessions immediately before streaming begins.',
        'Never hold a `Depends(get_db)` session open across the lifetime of a `StreamingResponse` generator — fetch required rows up front, close the session, then stream.',
        'Detect client disconnects via `await request.is_disconnected()` or ASGI disconnect cancellation inside the async generator to abort upstream LLM calls and stop token burn immediately.',
      ],
      redFlag:
        'Using FastAPI `BackgroundTasks` for durable critical workflows (they die silently on pod restart) or holding DB transactions open during external HTTP streaming.',
    },
  },

  PostgreSQL: {
    gap: {
      id: 'pg-gap-query-regression',
      skill: 'PostgreSQL',
      difficulty: 'Senior',
      prompt:
        'A multi-tenant `events` table reaches 250M rows. A query filtering by `(tenant_id, status)` and ordering by `created_at DESC LIMIT 50` regresses from 12ms to 4.8s right after a backfill, despite existing indexes. Walk through diagnosing and fixing it with zero write downtime.',
      whatTheyTest:
        'Practical `EXPLAIN (ANALYZE, BUFFERS)` literacy, composite B-tree column ordering, planner statistics, and lock-safe index creation.',
      strongAnswerPoints: [
        'Run `EXPLAIN (ANALYZE, BUFFERS)` to compare estimated vs actual row counts, check for Sequential Scan or huge heap fetches from non-selective indexes, and verify stale statistics (`ANALYZE events`) after the bulk backfill.',
        'Design a composite index aligned to equality-then-sort predicates — `(tenant_id, status, created_at DESC)` — or a partial index if one status dominates hot reads, avoiding expensive in-memory sorts.',
        'Deploy the index using `CREATE INDEX CONCURRENTLY` with a short `lock_timeout` and verify the index is valid (`pg_index.indisvalid`) before dropping superseded indexes.',
      ],
      redFlag:
        'Running plain `CREATE INDEX` on a live 250M-row table (blocking all writes) or indexing every column individually assuming Postgres will magically combine them cleanly.',
    },
    core: {
      id: 'pg-core-mvcc-migrations',
      skill: 'PostgreSQL',
      difficulty: 'Staff',
      prompt:
        'A write-heavy Postgres table accumulates severe bloat and an innocent `ALTER TABLE ADD COLUMN ...` migration causes a 90-second site-wide outage. Explain both MVCC bloat mechanics and lock-queue outages.',
      whatTheyTest:
        'Postgres locking queues (`AccessExclusiveLock`), MVCC dead tuples / HOT updates, autovacuum tuning, and zero-downtime migration discipline.',
      strongAnswerPoints: [
        'Explain lock queuing: even a metadata-only `ALTER TABLE` needing `AccessExclusiveLock` waits behind one slow read query and immediately blocks every subsequent read and write behind it — always wrap migrations with `SET lock_timeout = "2s"` and retry.',
        'Diagnose MVCC bloat via `pg_stat_user_tables` (`n_dead_tup`, `last_autovacuum`) and long-running `idle in transaction` sessions that pin the oldest xmin horizon and prevent vacuum from reclaiming dead tuples.',
        'Tune per-table `autovacuum_vacuum_scale_factor` / cost limits for huge hot tables, lower `fillfactor` to enable HOT updates when non-indexed columns churn, and use expand-and-contract (`NOT VALID` constraints + `VALIDATE CONSTRAINT`).',
      ],
      redFlag:
        'Running `VACUUM FULL` during peak traffic (takes a full table exclusive lock) or assuming `ADD COLUMN` never blocks because Postgres 11+ avoids table rewrites.',
    },
  },

  Redis: {
    gap: {
      id: 'redis-gap-stampede-ratelimit',
      skill: 'Redis',
      difficulty: 'Senior',
      prompt:
        'A cached homepage key expires every 60 seconds under 15k RPS and knocks over Postgres every minute. Also, your naive `GET` + `INCR` rate limiter lets bursts sneak through. Fix both cleanly.',
      whatTheyTest:
        'Cache stampede mitigation, atomic Redis operations (Lua), and eviction policy tradeoffs.',
      strongAnswerPoints: [
        'Prevent cache stampedes with singleflight / distributed lock coalescing (`SET lock NX PX`), probabilistic early expiration, or serving stale-while-refreshing with jittered TTLs.',
        'Make rate limiting atomic using a single Lua script (or Redis Functions) implementing token bucket / sliding window so check-and-increment cannot race across concurrent app servers.',
        'Separate cache instances (`allkeys-lru`/`allkeys-lfu`) from rate-limit/queue instances (`noeviction`) so cache eviction never silently deletes rate-limit or lock keys.',
      ],
      redFlag:
        'Using `GET` followed by `INCR` and `EXPIRE` in separate round trips (race condition + keys left without TTL on crash) or putting locks in an LRU-evicting cache.',
    },
    core: {
      id: 'redis-core-latency-spikes',
      skill: 'Redis',
      difficulty: 'Staff',
      prompt:
        'Your Redis cluster suddenly experiences 120ms latency stalls every 15 minutes and one shard sits at 92% CPU while five others sit at 15%. Walk through your root-cause diagnosis.',
      whatTheyTest:
        'Single-threaded command blocking, fork copy-on-write during snapshots, hot-key / hash-slot skew, and cluster operational hygiene.',
      strongAnswerPoints: [
        'Inspect `SLOWLOG GET`, `LATENCY DOCTOR`, and `redis-cli --bigkeys/--hotkeys` to catch O(N) blockers (`KEYS`, huge `HGETALL`/`SMEMBERS`, synchronous `DEL` on large collections instead of `UNLINK`).',
        'Check whether periodic stalls align with RDB/AOF `BGSAVE` forks triggering Linux copy-on-write page faults (especially with Transparent Huge Pages enabled) and disable THP + tune snapshot cadence.',
        'Resolve single-shard hot-key skew by sharding hot keys across suffixes, adding read replicas/local L1 short-TTL caching in app memory, and auditing hash-tag `{...}` overuse.',
      ],
      redFlag:
        'Running `KEYS *` in production to debug key distribution or assuming Redis Cluster automatically rebalances a single hot key across shards.',
    },
  },

  Kafka: {
    gap: {
      id: 'kafka-gap-idempotency-poison',
      skill: 'Kafka',
      difficulty: 'Senior',
      prompt:
        'A Kafka consumer processes billing events and occasionally double-charges customers after deployments, while a single malformed event stalls an entire partition for 2 hours. Redesign the consumer pipeline.',
      whatTheyTest:
        'At-least-once semantics, consumer idempotency, partition key selection, and dead-letter queue (DLQ) hygiene.',
      strongAnswerPoints: [
        'Explain that Kafka consumer restarts/rebalances inevitably redeliver uncommitted offsets (at-least-once), so consumers must deduplicate using a unique event/idempotency key committed atomically in the destination DB.',
        'Separate transient downstream errors (bounded retry topics with exponential backoff) from terminal deserialization/validation errors routed immediately to a Dead Letter Queue with original headers and offset metadata.',
        'Commit offsets explicitly only after durable side-effects succeed — never rely on `enable.auto.commit=true` for financial or state-mutating pipelines.',
      ],
      redFlag:
        'Claiming "just turn on Kafka exactly-once semantics" when the side effect hits an external PostgreSQL DB or Stripe API outside Kafka.',
    },
    core: {
      id: 'kafka-core-rebalance-outbox',
      skill: 'Kafka',
      difficulty: 'Staff',
      prompt:
        'During traffic bursts your Kafka consumer group enters endless rebalance storms with growing lag, and dual-writes between Postgres and Kafka occasionally lose events on crash. Fix both architecture flaws.',
      whatTheyTest:
        'Consumer liveness mechanics (`max.poll.interval.ms`), cooperative rebalancing, and the Transactional Outbox pattern.',
      strongAnswerPoints: [
        'Diagnose rebalance storms: slow batch processing exceeds `max.poll.interval.ms`, causing the broker to evict the consumer; shrink `max.poll.records`, decouple slow processing, and enable `CooperativeStickyAssignor` + static group membership.',
        'Eliminate Postgres/Kafka dual-write inconsistency with the Transactional Outbox pattern: write domain state and outbox event in one Postgres transaction, then relay to Kafka via Debezium CDC or a polling publisher.',
        'Protect partition ordering during retries by deciding consciously between per-key blocking vs non-blocking retry topics depending on domain monotonicity requirements.',
      ],
      redFlag:
        'Adding more consumer instances than partitions expecting higher throughput, or publishing to Kafka inside an open Postgres transaction.',
    },
  },

  AWS: {
    gap: {
      id: 'aws-gap-vpc-iam-cost',
      skill: 'AWS',
      difficulty: 'Senior',
      prompt:
        'A startup deploys ECS/EKS services in private subnets pulling large ML artifacts from S3. Within a month, AWS networking costs hit $9,000 and an IAM role leak exposes staging buckets. How do you harden security and eliminate the network bill?',
      whatTheyTest:
        'Practical AWS VPC networking, NAT Gateway cost traps, Gateway VPC Endpoints, and least-privilege IAM design.',
      strongAnswerPoints: [
        'Identify the NAT Gateway egress trap: traffic from private subnets to S3/DynamoDB routes through NAT Gateways ($0.045/GB + hourly) unless you attach free Gateway VPC Endpoints.',
        'Enforce least-privilege IAM: scoped task-level IAM roles (no instance-wide wildcard `*`), explicit bucket policies restricting access via `aws:SourceVpce`, and AWS Organizations SCPs isolating staging and production accounts.',
        'Audit cross-AZ data transfer between chatty services/databases and verify S3 lifecycle policies + CloudWatch log retention windows.',
      ],
      redFlag:
        'Moving application servers or databases into public subnets with public IPs just to avoid paying for a NAT Gateway.',
    },
    core: {
      id: 'aws-core-az-resilience',
      skill: 'AWS',
      difficulty: 'Staff',
      prompt:
        'An AWS Availability Zone experiences partial packet loss ("gray failure") — instances are not dead, so health checks flap and RDS failover takes 90s while JVM/Node clients keep hitting the old primary IP. How do you architect around gray failures?',
      whatTheyTest:
        'Real-world cloud resilience: AZ evacuation, DNS TTL caching pitfalls, RDS Proxy, and graceful degradation.',
      strongAnswerPoints: [
        'Use ALB target group health checks tuned with realistic thresholds plus automated AZ evacuation (Route 53 Application Recovery Controller / zonal shift) because gray failures degrade latency without killing processes.',
        'Eliminate stale primary IP caching after RDS Multi-AZ failover by placing RDS Proxy in front of databases (or configuring aggressive DNS TTL / fast connect timeouts + connection pool invalidation on read-only errors).',
        'Design static stability: pre-provision spare capacity across AZs so failover does not depend on AWS control-plane Auto Scaling APIs working during a regional event.',
      ],
      redFlag:
        'Assuming Multi-AZ automatically equals zero-downtime failover without testing DNS caching, connection pools, and control-plane dependencies.',
    },
  },

  GCP: {
    gap: {
      id: 'gcp-gap-cloudrun-iam',
      skill: 'GCP',
      difficulty: 'Senior',
      prompt:
        'A team deploys APIs on Cloud Run connecting to Cloud SQL and authenticating from GitHub Actions via exported JSON service-account keys. Identify the security and latency failure modes and redesign it.',
      whatTheyTest:
        'Modern GCP primitives: Workload Identity Federation, Cloud Run concurrency/cold-start tuning, and Private Service Connect / Cloud SQL Proxy.',
      strongAnswerPoints: [
        'Replace static JSON service-account keys immediately with Workload Identity Federation (OIDC from GitHub Actions) and dedicated per-service runtime service accounts with least-privilege IAM bindings.',
        'Tune Cloud Run `min-instances` for latency-sensitive paths, right-size concurrency per container (especially for single-threaded runtimes), and set CPU allocation appropriately when background async work exists.',
        'Connect to Cloud SQL over private IP / Direct VPC Egress via the Auth Proxy with bounded connection pools so spiky autoscaling cannot exhaust Postgres `max_connections`.',
      ],
      redFlag:
        'Storing long-lived GCP service account JSON files in repo secrets or leaving Cloud Run `max-instances` uncapped against a small Cloud SQL instance.',
    },
    core: {
      id: 'gcp-core-pubsub-bq-scale',
      skill: 'GCP',
      difficulty: 'Staff',
      prompt:
        'Your GCP analytics pipeline streams events through Pub/Sub into BigQuery. Costs jumped 4x after an analyst dashboard launched, and Pub/Sub push subscribers periodically trigger duplicate billing emails. Fix both.',
      whatTheyTest:
        'BigQuery cost mechanics (partitioning/clustering/slot reservations) and Pub/Sub delivery semantics.',
      strongAnswerPoints: [
        'Stop BigQuery full-table scans by enforcing `require_partition_filter = true` on date-partitioned tables, clustering on high-cardinality filter keys (`tenant_id`, `event_type`), and replacing `SELECT *` with column projections + materialized views.',
        'Treat Pub/Sub as at-least-once even when ordering or exactly-once flags are toggled: set realistic ack deadlines, configure dead-letter topics, and enforce idempotency keys in the subscriber database.',
        'Use BigQuery Storage Write API (committed/default streams) instead of legacy streaming inserts for higher throughput, lower cost, and schema validation.',
      ],
      redFlag:
        'Assuming Pub/Sub guarantees exactly-once side effects to external APIs, or adding `LIMIT 100` to BigQuery queries expecting it to reduce bytes scanned.',
    },
  },

  Docker: {
    gap: {
      id: 'docker-gap-multistage-security',
      skill: 'Docker',
      difficulty: 'Mid',
      prompt:
        'A team’s container image weighs 1.6GB, takes 9 minutes to rebuild on a 1-line code change, runs as `root`, and passes an `.npmrc` token via `ARG` during `docker build`. Fix all four flaws.',
      whatTheyTest:
        'Dockerfile layer caching, multi-stage builds, BuildKit secrets, and container attack-surface minimization.',
      strongAnswerPoints: [
        'Order layers from least- to most-frequently changing (copy lockfiles and install deps before `COPY . .`), add a strict `.dockerignore`, and use multi-stage builds copying only runtime artifacts into a slim/distroless final image.',
        'Remove `ARG` secrets (which leak permanently into `docker history` and image layers) and replace with BuildKit secret mounts (`RUN --mount=type=secret,id=npmrc ...`).',
        'Create and switch to an unprivileged non-root `USER`, pin base images by digest, and drop unnecessary Linux capabilities.',
      ],
      redFlag:
        'Running `rm -f secret.key` in a subsequent `RUN` layer thinking it removes the secret from the image history.',
    },
    core: {
      id: 'docker-core-pid1-cgroups',
      skill: 'Docker',
      difficulty: 'Senior',
      prompt:
        'A containerized service ignores `SIGTERM` for 30 seconds on every deploy (getting `SIGKILL`ed) and intermittently exits with code `137` despite host memory looking mostly free. Explain both kernel mechanics.',
      whatTheyTest:
        'PID 1 signal handling, shell-form vs exec-form `ENTRYPOINT`, and cgroup v2 memory accounting.',
      strongAnswerPoints: [
        'Explain PID 1 signal behavior: shell-form `CMD "node server.js"` runs `/bin/sh -c` as PID 1, which does not forward `SIGTERM` to child processes — switch to JSON exec-form `["node", "server.js"]` or use `tini`/`dumb-init` for signal forwarding and zombie reaping.',
        'Diagnose `Exit 137` as cgroup OOM kill (container memory limit breached, not host RAM), noting that older runtimes or page-cache/tmpfs usage can push container cgroup usage over the limit.',
        'Verify cgroup v2 awareness in the runtime (JVM `MaxRAMPercentage`, Go `GOMEMLIMIT`, Node heap limits) and inspect `dmesg` / container OOM events to confirm.',
      ],
      redFlag:
        'Blaming Docker networking for Exit 137 or increasing Kubernetes `terminationGracePeriodSeconds` instead of fixing why PID 1 ignores `SIGTERM`.',
    },
  },

  Kubernetes: {
    gap: {
      id: 'k8s-gap-zero-downtime',
      skill: 'Kubernetes',
      difficulty: 'Senior',
      prompt:
        'Even with `maxUnavailable: 0` on your Kubernetes Deployment, every rolling deploy produces 15–30 HTTP 502 errors. Walk through the exact packet/endpoint race condition and how to achieve true zero-downtime deploys.',
      whatTheyTest:
        'Kubernetes pod termination lifecycle vs async EndpointSlice/kube-proxy propagation, probes, and resource limits.',
      strongAnswerPoints: [
        'Explain the race: `SIGTERM` is sent to the container in parallel with EndpointSlice removal, so kube-proxy / Ingress controllers keep routing traffic to the terminating pod for a few seconds after it stops listening.',
        'Add a `lifecycle.preStop` hook (e.g., short `sleep 5–10s`) while failing readiness immediately, ensuring the app continues serving in-flight and arriving requests until endpoints converge, then drains gracefully.',
        'Pair readiness probes (shallow dependency check, removing pod from load balancer) separately from liveness probes, configure a `PodDisruptionBudget`, and avoid tight CPU limits that cause CFS quota throttling.',
      ],
      redFlag:
        'Pointing the liveness probe at Postgres/Redis so a brief DB blip triggers Kubernetes to restart every single healthy API pod simultaneously.',
    },
    core: {
      id: 'k8s-core-cascading-outage',
      skill: 'Kubernetes',
      difficulty: 'Staff',
      prompt:
        'During a 3x traffic spike, pods start entering `CrashLoopBackOff`, HPA scales to max replicas but half stay `Pending`, and the incident snowballs. Walk through your incident triage and structural fixes.',
      whatTheyTest:
        'Production Kubernetes incident forensics: liveness death spirals, node/IP scheduling constraints, and autoscaling stability.',
      strongAnswerPoints: [
        'Triage `Pending` pods immediately with `kubectl describe pod` to separate cluster-autoscaler lag, insufficient node CPU/memory requests, PodAntiAffinity constraints, or VPC CNI ENI IP exhaustion.',
        'Stop liveness-probe death spirals where slow responses under load fail liveness checks, killing pods and multiplying load onto surviving pods — reserve liveness for deadlocked processes and use `startupProbe` for slow booters.',
        'Stabilize autoscaling with HPA `behavior.scaleDown` stabilization windows, custom queue-depth/RPS metrics instead of raw CPU, and priority classes + load shedding so critical paths survive surges.',
      ],
      redFlag:
        'Blindly deleting crashing pods (`kubectl delete pod --all`) during an overload incident, wiping warm caches and amplifying cold-start thundering herds.',
    },
  },

  Terraform: {
    gap: {
      id: 'tf-gap-state-safety',
      skill: 'Terraform',
      difficulty: 'Senior',
      prompt:
        'Two engineers ran `terraform apply` from laptops simultaneously and corrupted shared state; a week later a harmless tag rename nearly recreated the production RDS database. Establish a safe production Terraform workflow.',
      whatTheyTest:
        'State locking, remote backends, destructive plan guardrails, and CI-driven GitOps discipline.',
      strongAnswerPoints: [
        'Move state to a versioned, encrypted remote backend with native locking (e.g., S3 with lockfile/DynamoDB or GCS) and block local production applies in favor of PR-gated CI plan/apply pipelines.',
        'Inspect `terraform plan` output for `-/+` force-replacement diffs before every apply, protect stateful resources (RDS, S3, KMS) with `lifecycle { prevent_destroy = true }`, and use `ignore_changes` deliberately.',
        'Never pass plaintext secrets directly into variables stored in state without recognizing Terraform state stores attribute values — generate or reference secrets via Secrets Manager/Vault data patterns.',
      ],
      redFlag:
        'Checking `terraform.tfstate` into Git or running `-auto-approve` on production pipelines without reviewing replacement diffs.',
    },
    core: {
      id: 'tf-core-monolith-refactor',
      skill: 'Terraform',
      difficulty: 'Staff',
      prompt:
        'Your company has one giant Terraform root module with 1,800 resources taking 14 minutes to plan, and any typo risks production databases. How do you split it into isolated stacks without recreating a single production resource?',
      whatTheyTest:
        'Blast-radius isolation, declarative state refactoring (`moved` / `import` / `removed` blocks), and drift management.',
      strongAnswerPoints: [
        'Partition along ownership and change-velocity boundaries (foundation VPC/IAM, stateful data layer, stateless app stacks per environment) passing minimal read-only outputs via remote state or SSM/Parameter Store lookups.',
        'Migrate live resources zero-downtime using declarative `removed { lifecycle { destroy = false } }` + `import` blocks (or `moved` blocks within a state) verified by zero-diff `terraform plan` runs.',
        'Schedule automated read-only drift-detection plans in CI so console click-ops changes surface within hours rather than surprising the next release.',
      ],
      redFlag:
        'Destroying and recreating stateful infrastructure to clean up module structure, or relying on fragile manual `terraform state rm` commands without backing up state snapshots.',
    },
  },

  'LLM / AI': {
    gap: {
      id: 'llm-gap-rag-evals',
      skill: 'LLM / AI',
      difficulty: 'Senior',
      prompt:
        'A founder complains that your RAG/agent feature "feels worse after last week’s prompt tweak" and occasionally fabricates citations from customer docs. How do you turn vibes-based prompting into a measurable production system?',
      whatTheyTest:
        'Whether you engineer real AI systems (evals, hybrid retrieval, grounding, schema validation) vs shipping fragile prompt wrappers.',
      strongAnswerPoints: [
        'Build a versioned golden evaluation dataset (50–200 real edge cases + failure tickets) scored on every PR for retrieval recall@k, citation faithfulness, structured-output validity, and task accuracy before shipping prompt/model changes.',
        'Upgrade naive vector-only search to hybrid retrieval (BM25 lexical + dense embeddings + cross-encoder reranking) with metadata filtering and structure-aware chunking so exact identifiers/SKUs are never missed.',
        'Constrain outputs via JSON Schema / tool-calling with deterministic post-validation verifying every cited chunk ID exists in retrieved context, plus an explicit abstain/fallback path when retrieval confidence is low.',
      ],
      redFlag:
        'Saying "just switch to a bigger model and add `DO NOT HALLUCINATE` in all caps to the system prompt" with zero offline eval harness.',
    },
    core: {
      id: 'llm-core-latency-cost',
      skill: 'LLM / AI',
      difficulty: 'Staff',
      prompt:
        'Your multi-step agent workflow costs $0.18 per run with a 14-second p95 latency, making unit economics unviable at 100k daily runs. Design a concrete plan to cut cost and latency by 60%+ without hurting eval scores.',
      whatTheyTest:
        'Production LLM systems engineering: prompt caching, model routing, parallel tool execution, and disciplined architecture tradeoffs.',
      strongAnswerPoints: [
        'Instrument step-level traces (TTFT, input/output tokens, tool latency) to find where budget actually goes — then replace LLM calls that do deterministic parsing/routing with plain code or a fast small model.',
        'Structure prompts with stable static prefixes (system instructions + tool schemas + shared context) first to maximize provider prompt-cache hit rates (often 50–80% input cost & TTFT drop).',
        'Execute independent retrieval/tool calls in parallel, stream partial UI progress immediately, apply tiered model routing (small model handles 80% routine intents, frontier model handles escalated ambiguity), and gate every optimization on the eval suite.',
      ],
      redFlag:
        'Optimizing cost blindly by truncating critical context without measuring accuracy regression, or chasing fine-tuning before exhausting retrieval, routing, and caching wins.',
    },
  },

  PyTorch: {
    gap: {
      id: 'pytorch-gap-oom-stability',
      skill: 'PyTorch',
      difficulty: 'Senior',
      prompt:
        'Fine-tuning a 7B model in PyTorch hits CUDA OOM on step 2 and loss turns to `NaN` once mixed precision is enabled. Walk through the exact memory accounting and numerical stability fixes.',
      whatTheyTest:
        'GPU memory math (weights + gradients + Adam states + activations), `bf16` vs `fp16`, and graph retention leaks.',
      strongAnswerPoints: [
        'Account for VRAM beyond weights: AdamW states + gradients + activations dominate memory; reduce footprint with activation checkpointing, gradient accumulation, LoRA/QLoRA, or ZeRO/FSDP sharding.',
        'Switch from `fp16` to `bf16` on Ampere+ GPUs (same exponent range as `fp32`, avoiding overflow/underflow `NaN`s without `GradScaler`), add gradient clipping (`clip_grad_norm_`), and audit loss scaling / LR warmup.',
        'Check for classic training-loop leaks like storing loss tensors directly in logging lists (`losses.append(loss)` instead of `loss.detach().item()`), which retains the entire autograd graph across steps.',
      ],
      redFlag:
        'Calling `torch.cuda.empty_cache()` every step thinking it fixes real peak OOMs, or ignoring optimizer state memory in VRAM estimates.',
    },
    core: {
      id: 'pytorch-core-utilization-serving',
      skill: 'PyTorch',
      difficulty: 'Staff',
      prompt:
        'Your multi-GPU PyTorch training/inference pipeline sits at 34% GPU utilization despite expensive H100 nodes. How do you profile the bottleneck and push hardware utilization above 75%?',
      whatTheyTest:
        'Deep systems profiling (`torch.profiler`), host-to-device data pipelines, `torch.compile`, and KV-cache serving throughput.',
      strongAnswerPoints: [
        'Capture a `torch.profiler` trace (Chrome/TensorBoard view) to separate CPU DataLoader starvation, host-device sync points (`.item()` / `.cpu()` inside step loops), NCCL all-reduce bubbles, and small-kernel launch overhead.',
        'Fix input starvation with pre-tokenized/sharded datasets (WebDataset/memmap), `pin_memory=True`, `non_blocking=True`, tuned `num_workers`, and apply `torch.compile` while eliminating dynamic-shape graph breaks.',
        'For LLM inference serving, move from static batching to continuous/inflight batching with PagedAttention (vLLM/SGLang) so KV-cache fragmentation no longer caps batch concurrency.',
      ],
      redFlag:
        'Throwing more GPUs at a 34%-utilized job when the actual bottleneck is single-threaded CPU preprocessing or synchronous disk I/O.',
    },
  },

  'Machine Learning': {
    gap: {
      id: 'ml-gap-leakage-skew',
      skill: 'Machine Learning',
      difficulty: 'Senior',
      prompt:
        'A churn/fraud model scored 0.94 AUC in offline notebooks but performs near random in production during its first week. Walk through the top structural failure modes you check first.',
      whatTheyTest:
        'Production ML rigor: target leakage, temporal split discipline, and online/offline feature parity.',
      strongAnswerPoints: [
        'Audit for target leakage and lookahead bias: random k-fold splits leak future outcomes into training, or features computed from post-event snapshots (e.g., "account_closed_flag" or full-history aggregates) are unavailable at prediction time.',
        'Verify training-serving skew by comparing exact feature distributions logged at inference time against offline training pipelines — mismatched null imputation, timezone windows, or tokenization silently break models.',
        'Establish a simple interpretable baseline (logistic regression / GBDT) with strict time-based holdouts and align offline metrics (PR-AUC / calibration at operating threshold) to real business cost.',
      ],
      redFlag:
        'Immediately trying a deeper neural architecture or hyperparameter sweep instead of auditing feature timestamps and online serving logs.',
    },
    core: {
      id: 'ml-core-drift-feedback',
      skill: 'Machine Learning',
      difficulty: 'Staff',
      prompt:
        'Three months after launching a ranking/scoring model, conversion quietly drops 18% with zero code deploys and zero API errors. Diagnose silent ML degradation and design a monitoring + rollout loop.',
      whatTheyTest:
        'Covariate/concept drift, upstream data-contract failures, feedback loops, and safe online experimentation.',
      strongAnswerPoints: [
        'Check upstream feature pipelines first (missing-value spikes, enum changes, silent schema nulls), then inspect feature distribution drift (PSI/KS stats) and prediction score calibration shift.',
        'Analyze selection/feedback-loop bias: if the model only sees labels for items it previously surfaced or approved, retraining naively reinforces blind spots — preserve a small randomized exploration/holdout slice.',
        'Ship model updates via shadow logging -> interleaved/stratified A/B tests with guardrail metrics (latency, fairness, downstream revenue), automated rollback triggers, and versioned data+model lineage.',
      ],
      redFlag:
        'Monitoring only HTTP 200s and p95 latency while having zero visibility into feature null rates, score distribution drift, or delayed ground-truth labels.',
    },
  },

  'Distributed Systems': {
    gap: {
      id: 'dist-gap-idempotency-retries',
      skill: 'Distributed Systems',
      difficulty: 'Senior',
      prompt:
        'Mobile clients retry a checkout API after 5-second timeouts. During a brief payment-gateway slowdown, retry traffic amplifies load 6x and creates duplicate charges. Redesign the protocol end-to-end.',
      whatTheyTest:
        'Core distributed systems primitives: idempotency keys, retry storms, backoff + jitter, and partial-failure state machines.',
      strongAnswerPoints: [
        'Require client-generated `Idempotency-Key` headers stored atomically in a unique DB table alongside request payload hash and state (`in_progress` / `completed`), returning the cached response on retries and rejecting mismatched payloads.',
        'Replace fixed-interval retries with capped exponential backoff + full jitter, retry budgets on clients/gateways, and strict distinction between retryable (503/429/timeout) vs non-retryable (400/422) errors.',
        'Propagate end-to-end deadlines so servers drop work once the caller’s timeout has already expired, preventing wasted work queues from piling up.',
      ],
      redFlag:
        'Checking if an order exists via `SELECT` then `INSERT` without a unique constraint/transaction, or retrying immediately in a tight loop on every 5xx.',
    },
    core: {
      id: 'dist-core-fencing-cascades',
      skill: 'Distributed Systems',
      difficulty: 'Staff',
      prompt:
        'A distributed worker holds a Redis lease lock to run an exclusive billing job, pauses for a 15-second GC/network stall, and wakes up after another worker already acquired the lock — corrupting shared storage. How do you make distributed exclusivity actually safe?',
      whatTheyTest:
        'Martin Kleppmann’s fencing-token insight, clock/pause fallacies in distributed locks, and graceful load shedding.',
      strongAnswerPoints: [
        'Explain why lease-based locks alone are unsafe for correctness: a paused process can still execute writes after its lease expires — safety requires a monotonically increasing fencing token checked by the storage layer on every write.',
        'Use consensus-backed coordination (or DB conditional updates `WHERE version = expected` / Postgres advisory locks within the same DB transaction) when strict correctness matters rather than best-effort Redis locks.',
        'Prevent single-dependency failures from cascading across the fleet with per-downstream circuit breakers, bulkhead isolation (separate pools), and early load shedding at the ingress edge.',
      ],
      redFlag:
        'Claiming "just increase the Redis lock TTL to 60 seconds" or "use Redlock" as a guarantee against paused clients writing stale mutations.',
    },
  },

  GraphQL: {
    gap: {
      id: 'gql-gap-nplus1-security',
      skill: 'GraphQL',
      difficulty: 'Senior',
      prompt:
        'A single GraphQL query fetching 50 projects with nested owners and recent tasks fires 151 SQL queries, and an external script crashes your API with a 12-level circular query. Fix performance and abuse protection.',
      whatTheyTest:
        'Request-scoped DataLoader batching, query complexity/depth limiting, and authorization at the resolver/domain layer.',
      strongAnswerPoints: [
        'Instantiate `DataLoader` per request (never globally, which leaks cross-tenant data and unbounded memory) so nested resolver keys coalesce into batched `WHERE id = ANY($1)` SQL queries.',
        'Enforce static query depth limits, weighted query-cost analysis (accounting for list multipliers like `first: 100`), timeouts, and Persisted Queries (allowlisting known client hashes in production) while disabling introspection publicly.',
        'Enforce authorization inside the domain/service layer rather than only at top-level query resolvers so deeply nested object paths cannot bypass tenant checks.',
      ],
      redFlag:
        'Creating a singleton DataLoader shared across requests or relying solely on HTTP rate limiting per IP to stop expensive nested queries.',
    },
    core: {
      id: 'gql-core-evolution-caching',
      skill: 'GraphQL',
      difficulty: 'Staff',
      prompt:
        'Three product teams share a GraphQL API serving web and iOS clients that stay on old app versions for 6 months. How do you evolve the schema safely, preserve edge caching, and avoid federation latency traps?',
      whatTheyTest:
        'Schema lifecycle governance, GraphQL HTTP caching realities, and architectural judgment on when NOT to use GraphQL.',
      strongAnswerPoints: [
        'Enforce additive-only schema evolution in CI (schema registry diffs blocking breaking renames/removals), track per-field usage telemetry before retiring `@deprecated` fields, and design nullable boundaries intentionally.',
        'Reclaim CDN caching using Automatic Persisted Queries (APQ) over HTTP `GET` with cache-control hints per type, or route high-volume public/binary/streaming endpoints to REST/SSE instead of forcing everything through GraphQL.',
        'In federated graphs, audit query plans for cross-subgraph fan-out waterfalls and keep tightly coupled entities co-located in the same subgraph.',
      ],
      redFlag:
        'Versioning GraphQL with `/graphql/v2` endpoints or blindly splitting every microservice into a federated subgraph with deep entity hops.',
    },
  },

  gRPC: {
    gap: {
      id: 'grpc-gap-proto-deadlines',
      skill: 'gRPC',
      difficulty: 'Senior',
      prompt:
        'A service upgrade renames and reuses a Protobuf field tag and silently corrupts downstream billing amounts, while a slow leaf RPC hangs an entire 4-hop call chain. Lay out Protobuf compatibility rules and deadline propagation.',
      whatTheyTest:
        'Protobuf wire encoding rules, `reserved` tags, gRPC status codes, and cascading deadline budgets.',
      strongAnswerPoints: [
        'Explain that Protobuf serializes by field number, not name: never reuse or change wire types of removed field numbers — mark them `reserved`, use `buf breaking` in CI, and respect proto3 explicit `optional` presence vs zero defaults.',
        'Always set explicit deadlines on every outbound gRPC call; gRPC automatically propagates the remaining deadline budget downstream so leaf services cancel work immediately when the caller budget expires.',
        'Map errors cleanly to canonical gRPC status codes (`INVALID_ARGUMENT`, `FAILED_PRECONDITION`, `UNAVAILABLE` with structured `google.rpc.Status` details) so clients know unambiguously what is safe to retry.',
      ],
      redFlag:
        'Deleting an old field number and assigning a new field to the same tag, or making gRPC calls with no deadline because "the internal network is fast."',
    },
    core: {
      id: 'grpc-core-http2-balancing',
      skill: 'gRPC',
      difficulty: 'Staff',
      prompt:
        'You scale a backend gRPC deployment from 3 to 15 Kubernetes pods during peak traffic, yet the 12 new pods receive 0% of the traffic while the original 3 melt down. Why does this happen and how do you fix it?',
      whatTheyTest:
        'HTTP/2 multiplexing vs L4 load balancing — one of the most classic real-world gRPC production traps.',
      strongAnswerPoints: [
        'Explain that gRPC multiplexes thousands of RPCs over a single long-lived HTTP/2 TCP connection, so Kubernetes default L4 kube-proxy balancing pins all traffic to the original pods until connections drop.',
        'Solve via L7 HTTP/2-aware load balancing (Envoy / Cilium / service mesh / ALB gRPC target group) or client-side load balancing using headless Kubernetes DNS/xDS with `round_robin` policy.',
        'Configure server `MaxConnectionAge` (+ jitter) so long-lived clients gracefully recycle connections onto newly scaled pods, and tune HTTP/2 keepalive pings + flow-control windows for streaming RPCs.',
      ],
      redFlag:
        'Blaming Kubernetes DNS caching alone or disabling HTTP/2 multiplexing by opening a fresh gRPC channel on every request.',
    },
  },

  ClickHouse: {
    gap: {
      id: 'ch-gap-mergetree-inserts',
      skill: 'ClickHouse',
      difficulty: 'Senior',
      prompt:
        'A team moves product analytics from Postgres to ClickHouse, runs 500 single-row `INSERT`s/sec, and within hours ClickHouse rejects writes with `Too many parts` while dashboard queries scan billions of rows. Redesign the schema and ingestion.',
      whatTheyTest:
        'MergeTree part mechanics, sparse primary index (`ORDER BY`) design, and batched ingestion fundamentals.',
      strongAnswerPoints: [
        'Never trickle single-row inserts synchronously into MergeTree: batch inserts (10k–100k rows or every 1–5s), enable `async_insert` with wait/flush thresholds, or ingest via Kafka/Buffer/batching workers so background merges keep up.',
        'Design the `ORDER BY` sorting key for actual query filters from lowest-to-highest cardinality prefix (e.g., `(tenant_id, event_type, toStartOfHour(ts), user_id)`), because ClickHouse uses a sparse granule index (default 8,192 rows), not a B-tree.',
        'Use `LowCardinality(String)` for repetitive enums, keep partition granularity coarse (monthly, not hourly/per-tenant), and verify granule pruning via `EXPLAIN indexes = 1`.',
      ],
      redFlag:
        'Partitioning by `user_id` or `toStartOfHour(ts)` creating tens of thousands of tiny partitions, or treating ClickHouse like an OLTP database with frequent `ALTER TABLE UPDATE/DELETE` mutations.',
    },
    core: {
      id: 'ch-core-rollups-dedup',
      skill: 'ClickHouse',
      difficulty: 'Staff',
      prompt:
        'Your 8B-row ClickHouse events table needs both deduplicated mutable status reads and sub-200ms p95 multi-tenant rollup dashboards, but queries using `FINAL` and large `JOIN`s keep hitting `MEMORY_LIMIT_EXCEEDED`. How do you architect it?',
      whatTheyTest:
        'Production ClickHouse data modeling: Materialized Views (`AggregatingMergeTree`), deduplication without `FINAL` blowups, and join memory discipline.',
      strongAnswerPoints: [
        'Replace repeated raw-table aggregations with incremental Materialized Views writing into `SummingMergeTree` or `AggregatingMergeTree` (`-State`/`-Merge` combinators) so dashboards scan pre-aggregated thousands of rows instead of billions.',
        'Avoid scanning entire unmerged tables with `FINAL` on huge ranges: either scope `FINAL` tightly with partition/PK predicates, or model latest-state queries with `argMax(col, updated_at)` / periodic compaction.',
        'Put the smaller dimension table on the right side of `JOIN`s (or load it into an in-memory ClickHouse `Dictionary`), denormalize hot lookup attributes at ingest time, and set `max_bytes_before_external_group_by` as a safety valve.',
      ],
      redFlag:
        'Assuming `ReplacingMergeTree` deduplicates rows synchronously on insert or joining two multi-billion-row raw tables on every user page load.',
    },
  },

  'CI/CD': {
    gap: {
      id: 'cicd-gap-fast-safe-pipeline',
      skill: 'CI/CD',
      difficulty: 'Mid',
      prompt:
        'A 12-engineer startup’s CI pipeline takes 32 minutes per PR, devs bypass tests to hotfix bugs, and staging differs subtly from production because images are rebuilt per environment. Redesign the pipeline.',
      whatTheyTest:
        'Build-once-promote-many artifact discipline, PR feedback speed, and safe database migration gating.',
      strongAnswerPoints: [
        'Build one immutable container artifact per commit SHA, verify it in staging, and promote that exact image digest to production — never rebuild per environment.',
        'Cut PR cycle time under 6–8 minutes using layer/dependency caching, parallel test sharding, path-based change detection, and separating fast blocking PR checks from nightly slow suites.',
        'Gate deployments with automated smoke checks, backward-compatible DB migrations run before rolling out new app pods, and a tested 1-click rollback path.',
      ],
      redFlag:
        'Running `git pull && npm install` directly on production servers over SSH or running destructive migrations coupled tightly to application startup.',
    },
    core: {
      id: 'cicd-core-supply-chain-canary',
      skill: 'CI/CD',
      difficulty: 'Senior',
      prompt:
        'How do you harden a GitHub Actions CI/CD pipeline against supply-chain compromise and flaky deploys without turning deployments into a bureaucratic bottleneck?',
      whatTheyTest:
        'Modern CI/CD security (OIDC, SHA pinning, least-privilege tokens) and progressive delivery mechanics.',
      strongAnswerPoints: [
        'Eliminate static cloud access keys by using OIDC federation for short-lived scoped credentials, set `permissions: contents: read` by default, and pin third-party Actions to full immutable commit SHAs.',
        'Prevent untrusted fork PRs from accessing secrets (`pull_request_target` pitfalls), generate SBOM/provenance attestations, and quarantine/auto-file flaky tests rather than normalizing "click Re-run 3 times."',
        'Pair feature flags with progressive canary rollouts (5% -> 25% -> 100%) wired to automatic error-rate and p99 latency rollback gates.',
      ],
      redFlag:
        'Giving `GITHUB_TOKEN` broad write permissions globally or pinning third-party Actions to mutable tags like `@main` / `@v2`.',
    },
  },

  Linux: {
    gap: {
      id: 'linux-gap-use-triage',
      skill: 'Linux',
      difficulty: 'Senior',
      prompt:
        'A production Linux host shows load average 48 on an 8-core box, SSH feels laggy, and writes suddenly fail with `No space left on device` even though `df -h` shows 40% free disk. Walk through your 5-minute triage.',
      whatTheyTest:
        'USE-method Linux debugging, understanding load average (CPU vs uninterruptible I/O `D` state), inodes, and deleted-but-open file descriptors.',
      strongAnswerPoints: [
        'Check `df -i` for inode exhaustion (millions of tiny temp/session files) and `lsof +L1` for huge unlinked log files still held open by a running daemon (reclaimed once the process closes/reloads the FD).',
        'Remember Linux load average includes both runnable (`R`) and uninterruptible disk-wait (`D`) tasks: run `vmstat 1`, `mpstat -P ALL 1`, and `iostat -xz 1` to distinguish CPU saturation from saturated disk I/O or swap thrashing.',
        'Inspect `dmesg -T` for OOM killer invocations, disk resets, or filesystem remount-read-only events before restarting anything.',
      ],
      redFlag:
        'Immediately rebooting the host without capturing `dmesg`/`lsof`/`iostat` evidence, or assuming high load average always means 100% CPU usage.',
    },
    core: {
      id: 'linux-core-tcp-kernel',
      skill: 'Linux',
      difficulty: 'Staff',
      prompt:
        'During bursty traffic a reverse proxy starts dropping new connections and logging `Cannot assign requested address` and `Too many open files` despite low CPU. Diagnose the kernel networking limits and fix them safely.',
      whatTheyTest:
        'TCP socket lifecycle, file descriptor caps, listen queues, ephemeral port exhaustion, and safe production kernel inspection.',
      strongAnswerPoints: [
        'Diagnose `Too many open files` by checking per-process `ulimit -n` (`LimitNOFILE` in systemd) and `ss -s` socket counts; diagnose `Cannot assign requested address` as ephemeral port exhaustion (`ip_local_port_range` + `TIME_WAIT` buildup) solved primarily by enabling HTTP keep-alive upstream connection pooling.',
        'Check `netstat -s` / `nstat` for listen queue overflows (`ListenOverflows` / `ListenDrops`) caused by low `net.core.somaxconn` or app `backlog`, plus `nf_conntrack` table drops (`dmesg`).',
        'Profile live bottlenecks with low-overhead eBPF/perf tools (`bpftrace`, `perf top`) instead of attaching `strace` blindly to latency-critical production processes (which incurs massive ptrace slowdown).',
      ],
      redFlag:
        'Enabling `net.ipv4.tcp_tw_recycle` (removed/broken behind NAT) or attaching unfiltered `strace -f` to a high-RPS production proxy.',
    },
  },

  SQL: {
    gap: {
      id: 'sql-gap-correctness-locks',
      skill: 'SQL',
      difficulty: 'Mid',
      prompt:
        'An inventory checkout query checks `SELECT stock FROM items WHERE id = $1` in app code and then runs `UPDATE items SET stock = stock - 1`, allowing overselling under concurrency. Also, a reporting query using `NOT IN (SELECT ...)` returns 0 rows unexpectedly. Fix both.',
      whatTheyTest:
        'Atomic SQL concurrency control and subtle SQL three-valued `NULL` logic.',
      strongAnswerPoints: [
        'Eliminate the read-modify-write race by doing an atomic conditional update (`UPDATE items SET stock = stock - 1 WHERE id = $1 AND stock >= 1 RETURNING stock`) or locking the row with `SELECT ... FOR UPDATE` inside one transaction.',
        'Explain the `NOT IN` NULL trap: if the subquery returns even a single `NULL`, `x NOT IN (1, 2, NULL)` evaluates to `UNKNOWN` for every row and returns empty — rewrite with `NOT EXISTS` or `LEFT JOIN ... WHERE right.id IS NULL`.',
        'Replace correlated per-row subqueries in reporting queries with window functions (`ROW_NUMBER()`, `SUM() OVER (...)`) to scan the dataset once.',
      ],
      redFlag:
        'Wrapping `SELECT` and `UPDATE` in an app-level mutex on one server (fails with multiple replicas) or assuming `NOT IN` ignores NULLs.',
    },
    core: {
      id: 'sql-core-isolation-pagination',
      skill: 'SQL',
      difficulty: 'Senior',
      prompt:
        'A ledger transfer system occasionally suffers deadlocks and write-skew anomalies under Read Committed, and page 500 of your activity feed (`OFFSET 25000 LIMIT 50`) takes 3.5 seconds. Fix all three.',
      whatTheyTest:
        'ANSI isolation anomalies (write skew), deterministic deadlock prevention, and keyset pagination.',
      strongAnswerPoints: [
        'Prevent transfer deadlocks by acquiring row locks in a deterministic canonical order (e.g., always lock `LEAST(from_id, to_id)` before `GREATEST(from_id, to_id)` via `FOR UPDATE`).',
        'Explain write skew (two concurrent transactions read overlapping state and commit disjoint updates violating an invariant) and solve with `SERIALIZABLE` + retry loops, `SELECT ... FOR UPDATE` on a parent scope row, or database exclusion/unique constraints.',
        'Replace `OFFSET N` pagination (which scans and discards N rows and skips/duplicates rows when live inserts arrive) with keyset/cursor pagination (`WHERE (created_at, id) < ($cursor_ts, $cursor_id) ORDER BY created_at DESC, id DESC LIMIT 50`).',
      ],
      redFlag:
        'Switching the entire database globally to `SERIALIZABLE` without implementing serialization-failure retry handling (`SQLSTATE 40001`).',
    },
  },
};

// Map secondary canonical skills from resumeDetector.ts to our 28 primary interview domains
const SKILL_ALIAS_MAP: Record<string, string> = {
  Django: 'Python',
  Flask: 'FastAPI',
  MySQL: 'PostgreSQL',
  MongoDB: 'SQL',
  Elasticsearch: 'Distributed Systems',
  Spark: 'ClickHouse',
  TensorFlow: 'PyTorch',
  'Spring Boot': 'Java',
  Azure: 'AWS',
  Cloudflare: 'Distributed Systems',
  Vue: 'React',
  Angular: 'React',
  Svelte: 'React',
  'React Native': 'React',
  'Tailwind CSS': 'TypeScript',
  Playwright: 'TypeScript',
  'C++': 'Rust',
  'C#': 'Java',
  Kotlin: 'Java',
  Swift: 'TypeScript',
  Ruby: 'Python',
  PHP: 'SQL',
  Flutter: 'React',
};

interface SystemDesignTemplate extends QuestionTemplate {
  tags: RegExp;
}

const SYSTEM_DESIGN_BANK: SystemDesignTemplate[] = [
  {
    id: 'sys-design-webhooks',
    skill: 'Distributed Systems',
    difficulty: 'Senior',
    tags: /api|backend|platform|saas|webhook|b2b|payments|fintech|full[\s-]?stack|engineer/i,
    prompt:
      'Design a multi-tenant outbound webhook delivery engine that delivers 5M events/day with HMAC signing, ordered per-customer delivery where required, exponential retries, and protection against one slow customer stalling everyone else.',
    whatTheyTest:
      'End-to-end backend architecture judgment: noisy-neighbor isolation, durability, security, and operational observability.',
    strongAnswerPoints: [
      'Persist events durably via an outbox/queue, shard dispatch workers or maintain per-tenant concurrency caps + circuit breakers so a single customer returning 30-second timeouts cannot starve other tenants.',
      'Sign payloads with timestamp + HMAC-SHA256 (`X-Signature` + replay window), enforce outbound SSRF protections (block RFC1918/metadata IPs), and deliver unique event IDs so receivers can deduplicate.',
      'Provide customer-visible delivery logs, dead-letter inspection, and replay endpoints with bounded exponential backoff + jitter and automatic endpoint disabling after sustained failure.',
    ],
    redFlag:
      'Making synchronous HTTP calls to customer webhook URLs inline inside the core API request handler.',
  },
  {
    id: 'sys-design-ai-eval-control',
    skill: 'LLM / AI',
    difficulty: 'Staff',
    tags: /\bai\b|\bllm\b|agent|rag|ml|pytorch|machine learning|copilot|voice|model/i,
    prompt:
      'Design the orchestration, sandboxing, and observability control plane for a production AI agent that executes multi-step customer workflows across third-party APIs with strict latency and safety guarantees.',
    whatTheyTest:
      'Real AI platform systems design beyond prompt chaining: deterministic guardrails, human-in-the-loop approvals, and cost/safety containment.',
    strongAnswerPoints: [
      'Model agent runs as durable state machines (e.g., Temporal/DB-backed step logs) so tool retries, timeouts, and human-approval pauses resume deterministically without re-executing side effects.',
      'Enforce hard permission boundaries outside the LLM: scoped per-tenant OAuth tokens, read-vs-write tool separation requiring explicit confirmation on destructive actions, and token/step budget caps.',
      'Capture structured trace trees (prompt version, retrieved chunks, tool payloads, latency, token spend) feeding directly into automated regression evals and dataset curation.',
    ],
    redFlag:
      'Letting an LLM loop indefinitely in memory inside an HTTP request while trusting prompt instructions alone to prevent unauthorized writes.',
  },
  {
    id: 'sys-design-usage-metering',
    skill: 'SQL',
    difficulty: 'Senior',
    tags: /billing|fintech|payments|data|analytics|clickhouse|kafka|saas|usage|enterprise/i,
    prompt:
      'Design a real-time usage metering and billing pipeline for a developer API handling 25k RPS: customers need near-live dashboards, hard spend caps within seconds, and 100% auditable month-end invoices.',
    whatTheyTest:
      'Balancing low-latency approximate enforcement with exact, auditable financial accounting.',
    strongAnswerPoints: [
      'Split the hot enforcement path (fast Redis counters / local buffered increments syncing asynchronously for spend-cap alerts) from the durable accounting path (idempotent event log -> deduplicated ledger for invoicing).',
      'Assign globally unique event IDs at API ingress so retries across Kafka/workers never double-bill a customer, and store immutable raw usage records to support invoice disputes and backfills.',
      'Pre-aggregate windowed metrics (minute/hour rollups) for fast customer dashboards while keeping invoice generation deterministic and reproducible from immutable ledger slices.',
    ],
    redFlag:
      'Running `UPDATE accounts SET credits = credits - 1` synchronously against a single Postgres row on every one of 25,000 requests per second.',
  },
  {
    id: 'sys-design-realtime-sync',
    skill: 'React',
    difficulty: 'Senior',
    tags: /front[\s-]?end|full[\s-]?stack|react|next|collaborat|workspace|editor|realtime|real-time|ui/i,
    prompt:
      'Design a responsive collaborative workspace (think Linear/Figma-style issue board) supporting optimistic edits, offline reconnection, and live multi-user updates across 200 concurrent users in one workspace.',
    whatTheyTest:
      'Client-server state synchronization, optimistic rollback semantics, reconnection catch-up, and fan-out efficiency.',
    strongAnswerPoints: [
      'Assign monotonic server sequence IDs (sync cursors) to mutations so reconnecting WebSocket clients fetch exact delta gaps rather than full-state reloads or silently missing edits.',
      'Implement optimistic local mutations tagged with client mutation IDs, reconciling cleanly on server ACK and rolling back with clear user feedback on conflict or authorization failure.',
      'Use a pub/sub fan-out layer (Redis Pub/Sub / NATS) scoped by workspace channel with presence heartbeats and throttled broadcasts so active rooms do not overwhelm client rendering.',
    ],
    redFlag:
      'Refetching the entire workspace dataset over REST on every WebSocket ping, or assuming WebSocket delivery means messages never drop across mobile network switches.',
  },
  {
    id: 'sys-design-rate-limit-failover',
    skill: 'Kubernetes',
    difficulty: 'Staff',
    tags: /infra|devops|sre|platform|kubernetes|aws|gcp|terraform|cloud|security|scale/i,
    prompt:
      'Design a global multi-region API ingress and rate-limiting tier that absorbs 10x DDoS/bot spikes, fails over cleanly if an entire cloud region degrades, and keeps steady-state p99 overhead under 5ms.',
    whatTheyTest:
      'Edge/regional architecture, stateful vs stateless failover tradeoffs, and operational simplicity.',
    strongAnswerPoints: [
      'Terminate TLS and enforce coarse volumetric/bot filtering at the edge (Cloudflare/Anycast WAF) before traffic hits regional load balancers, reserving regional Redis token buckets for fine-grained tenant quotas.',
      'Degrade rate-limiter failures gracefully (fail-open with local in-memory per-instance fallback caps rather than taking the whole API down if Redis blips).',
      'Be explicit about data-layer replication tradeoffs during regional failover (RPO/RTO, write-leader promotion, preventing split-brain writes) and run periodic game-day traffic drains.',
    ],
    redFlag:
      'Designing active-active cross-region synchronous writes without acknowledging cross-continent speed-of-light latency (80–150ms per RTT).',
  },
  {
    id: 'sys-design-search-pipeline',
    skill: 'PostgreSQL',
    difficulty: 'Senior',
    tags: /search|index|data|catalog|marketplace|python|go|rust|java|backend/i,
    prompt:
      'Design a multi-tenant full-text + structured-filter search pipeline over 50M frequently updated documents with sub-150ms p95 search latency, near-real-time index freshness (<5s), and strict tenant isolation.',
    whatTheyTest:
      'Indexing architecture, consistency lag handling, query latency budgets, and avoiding over-engineering before scale demands it.',
    strongAnswerPoints: [
      'Decouple transactional writes from search indexing via CDC/outbox events feeding batch indexers, handling index lag cleanly for the writing user (e.g., optimistic UI or read-your-writes fallback).',
      'Enforce tenant isolation via mandatory tenant filter predicates at the query-builder boundary (never string-concatenated user queries) and route whale tenants to dedicated shards/indices if skew appears.',
      'Support zero-downtime reindexing (dual-write + alias swap) whenever analyzers or embedding models change, and track zero-result rate + p99 latency by query shape.',
    ],
    redFlag:
      'Using `ILIKE "%term%"` directly on 50M Postgres rows in production or reindexing in-place while deleting live documents.',
  },
];

const CANONICAL_DOMAIN_LOOKUP = new Map<string, string>(
  Object.keys(DOMAIN_QUESTION_BANK).map((k) => [k.toLowerCase(), k]),
);

const ALIAS_LOOKUP = new Map<string, string>(
  Object.entries(SKILL_ALIAS_MAP).map(([k, v]) => [k.toLowerCase(), v]),
);

function resolveDomainKey(skill: string): string | null {
  const lower = skill.toLowerCase();
  const exact = CANONICAL_DOMAIN_LOOKUP.get(lower);
  if (exact) return exact;
  return ALIAS_LOOKUP.get(lower) ?? null;
}

export function getJobSkillBreakdown(
  job: RealJob,
  candidate: CandidateResume | null,
): JobSkillBreakdown {
  const orderedRaw: string[] = [
    ...(job.requiredSkills ?? []),
    ...(job.skills ?? []),
    ...extractSkillsFromText(`${job.title} ${job.text}`),
    ...(job.niceToHaveSkills ?? []),
  ];

  const seen = new Set<string>();
  const jobSkills: string[] = [];
  for (const sk of orderedRaw) {
    const trimmed = sk.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    jobSkills.push(trimmed);
  }

  if (!candidate) {
    return {
      jobSkills,
      matchedSkills: [],
      missingSkills: jobSkills,
    };
  }

  const candSet = new Set(candidate.skills.map((s) => s.toLowerCase()));
  const matchedSkills = jobSkills.filter((s) => candSet.has(s.toLowerCase()));
  const missingSkills = jobSkills.filter((s) => !candSet.has(s.toLowerCase()));

  return {
    jobSkills,
    matchedSkills,
    missingSkills,
  };
}

function toPrepQuestion(
  tpl: QuestionTemplate,
  code: string,
  category: PrepQuestion['category'],
  displaySkill?: string,
): PrepQuestion {
  return {
    id: tpl.id,
    code,
    skill: displaySkill ?? tpl.skill,
    category,
    difficulty: tpl.difficulty,
    prompt: tpl.prompt,
    whatTheyTest: tpl.whatTheyTest,
    strongAnswerPoints: [...tpl.strongAnswerPoints],
    redFlag: tpl.redFlag,
  };
}

function rankSystemDesignForJob(job: RealJob): SystemDesignTemplate[] {
  const corpus = `${job.title} ${job.text.slice(0, 1400)}`;
  const matched: SystemDesignTemplate[] = [];
  const rest: SystemDesignTemplate[] = [];
  for (const item of SYSTEM_DESIGN_BANK) {
    if (item.tags.test(corpus)) matched.push(item);
    else rest.push(item);
  }
  return [...matched, ...rest];
}

function extractFundingOrStageClue(job: RealJob): string | null {
  const text = job.text;
  const ycBatch = text.match(/\bYC\s*[WSFX]\d{2}\b/i);
  const seriesMatch = text.match(
    /\b(?:pre-?seed|seed|series\s+[a-e])\b(?:\s*\([^)]{2,30}\))?/i,
  );
  const raisedMatch = text.match(
    /\braised\s+\$\d+(?:\.\d+)?\s*(?:[mkb]|million|billion)\b/i,
  );
  const profitableMatch = /\b(?:profitable|bootstrapped|ramen profitable|cash[- ]flow positive)\b/i.test(text);

  if (ycBatch && raisedMatch) return `${ycBatch[0].toUpperCase()} (${raisedMatch[0]})`;
  if (raisedMatch && seriesMatch) return `${seriesMatch[0]} (${raisedMatch[0]})`;
  if (raisedMatch) return raisedMatch[0];
  if (ycBatch) return ycBatch[0].toUpperCase();
  if (seriesMatch) return seriesMatch[0];
  if (profitableMatch) return 'bootstrapped / profitable';
  if (job.ycBacked) return 'YC-backed';
  return null;
}

function buildFounderQuestions(job: RealJob): FounderQuestion[] {
  const company = job.company.trim() || 'the team';
  const text = `${job.title} ${job.text}`;
  const candidates: FounderQuestion[] = [];

  // 1. Stage / Funding / Runway / YC trajectory question
  const stageClue = extractFundingOrStageClue(job);
  if (stageClue) {
    candidates.push({
      topic: 'Stage & Technical Risk',
      question: `I saw ${company} is ${stageClue}. Looking 12 months out, what is the single hardest engineering or architectural bottleneck between today’s product and the milestone that unlocks your next stage?`,
      whyItWorks:
        'Signals you think like an owner tied to company milestones, not a ticket taker — and reveals whether their real problems are scale, product-market iteration, or technical debt.',
    });
  } else if (job.sourceType === 'hn') {
    candidates.push({
      topic: 'Founder Priority & 90-Day Impact',
      question: `Since you posted this role directly on Hacker News, what specific messy system or customer bottleneck at ${company} would make you look back 90 days from now and say "this hire changed our trajectory"?`,
      whyItWorks:
        'Founders who recruit on HN hire for high-agency problem solvers; this forces concrete expectations instead of vague job-description boilerplate.',
    });
  }

  // 2. AI / LLM / Agents domain-specific clue
  const aiMatch = text.match(
    /\b(voice\s+ai|ai\s+agents?|agentic|rag|evals?|llm|fine-?tun(?:e|ing)|inference|copilot|multimodal)\b/i,
  );
  if (aiMatch) {
    const aiTerm = aiMatch[0];
    candidates.push({
      topic: 'AI Reliability & Evals',
      question: `Your post highlights ${aiTerm}. Right now, how does the team measure regressions before shipping prompt or model changes, and where do you intentionally draw the line between deterministic code and model reasoning?`,
      whyItWorks:
        'Immediately separates serious AI engineers from prompt-wrapper tourists — and tells you whether the team has real engineering rigor or brittle demos.',
    });
  }

  // 3. Scale / Latency / Compliance / Domain architecture clue
  const complianceMatch = text.match(
    /\b(fintech|payments?|banking|ledger|healthcare|hipaa|soc\s*2|defense|gov|on-?prem|self-?hosted|regulated)\b/i,
  );
  const scaleMatch = text.match(
    /\b(low[- ]latency|high[- ]throughput|real[- ]time|millions?\s+of|billions?\s+of|petabytes?|distributed|sub-?millisecond)\b/i,
  );
  if (complianceMatch) {
    candidates.push({
      topic: 'Reliability & Compliance Tradeoffs',
      question: `Building in ${complianceMatch[0]} adds real auditability and blast-radius constraints. How does ${company} balance shipping speed with correctness and safe production deployments today?`,
      whyItWorks:
        'Shows mature engineering judgment around risk and exposes whether their release process is disciplined CI/CD or painful manual sign-offs.',
    });
  } else if (scaleMatch) {
    candidates.push({
      topic: 'Critical-Path Bottlenecks',
      question: `Your post mentions ${scaleMatch[0]} workloads. If usage 5x’d next quarter, which layer of ${company}’s current stack — database, queues, compute, or third-party dependencies — would break first?`,
      whyItWorks:
        'Technical founders love honest architecture talk; their answer reveals real engineering depth and what you will actually work on.',
    });
  }

  // 4. Remote / Distributed / Location operating cadence clue
  const tzMatch = text.match(
    /\b(async|time\s*zone|overlap|pst|est|cet|ist|emea|americas|hybrid|in-?person|on-?site)\b/i,
  );
  if (job.remote) {
    candidates.push({
      topic: 'Remote Engineering Cadence',
      question: `With this role being remote${tzMatch ? ` (and noting "${tzMatch[0]}" in the post)` : ''}, how do engineers at ${company} ship high-stakes architectural changes — RFCs, incident handoffs, and code reviews — without getting stuck waiting on synchronous meetings?`,
      whyItWorks:
        'Tests whether "remote" means a genuinely async, high-trust engineering culture or a meeting-heavy HQ that treats remote engineers as second-class.',
    });
  } else if (job.location && job.location.trim() && !/^remote$/i.test(job.location.trim())) {
    candidates.push({
      topic: 'In-Person Velocity & Deep Work',
      question: `With the team working out of ${job.location}, how do you balance high-bandwidth whiteboard collaboration with protecting uninterrupted deep-focus engineering blocks?`,
      whyItWorks:
        'Demonstrates you value high-output execution and surfaces whether the office culture is energizing or chaotic.',
    });
  }

  // 5. Founding / Early-stage role scope OR explicit salary / leveling clarity
  const isFounding = /\bfounding\b|\bfirst\s+engineer\b|\b0\s*(?:to|-)\s*1\b/i.test(text);
  if (isFounding) {
    candidates.push({
      topic: 'Founding Scope & Customer Proximity',
      question: `In a founding-stage seat at ${company}, how directly do engineers talk to customers and influence product scope versus executing against an already-defined roadmap?`,
      whyItWorks:
        'Clarifies actual ownership vs. inflated "founding" titles and proves you care about building things users pay for.',
    });
  }

  const hasExplicitSalary =
    Boolean(job.salary?.trim()) &&
    !/not\s+listed|unknown|n\/a|competitive/i.test(job.salary.trim());
  if (hasExplicitSalary) {
    candidates.push({
      topic: 'Leveling & Ownership Bar',
      question: `I appreciate the transparent compensation range (${job.salary.trim()}). Internally, what concrete technical outcomes separate someone operating at the top of this band at ${company} over their first year?`,
      whyItWorks:
        'Anchors compensation to measurable engineering leverage and gives you the exact rubric for both the offer negotiation and your first performance review.',
    });
  }

  // Fallbacks to guarantee 4 sharp, distinct founder questions even on terse postings
  const fallbacks: FounderQuestion[] = [
    {
      topic: 'Technical Debt & Bet-the-Company Decisions',
      question: `What is one deliberate technical shortcut ${company} took over the past year to move fast that you’re now ready to pay down — and one bet that paid off better than expected?`,
      whyItWorks:
        'Invites candor about real codebase health and shows you understand startup tradeoffs instead of demanding ivory-tower perfection.',
    },
    {
      topic: 'Production Ownership & On-Call',
      question: `Walk me through the last painful production incident at ${company}: how did you detect it, how long did recovery take, and what changed in your tooling or architecture afterward?`,
      whyItWorks:
        'Reveals observability maturity, blameless engineering culture, and whether on-call is sustainable or burnout-inducing.',
    },
    {
      topic: '90-Day Proof of Success',
      question: `If I join ${company} as ${job.title || 'an engineer'}, what specific technical deliverable or metric shift in the first 90 days would make this hire an unambiguous win?`,
      whyItWorks:
        'Forces alignment on concrete impact and gives you an exact story to mirror back in your closing pitch.',
    },
    {
      topic: 'Engineering Autonomy & Shipping Loop',
      question: `From the moment an engineer spots a friction point in production to merging and deploying a fix, how many approvals or handoffs sit in the way at ${company}?`,
      whyItWorks:
        'Exposes real shipping velocity and operational friction far better than asking "what is the engineering culture like?"',
    },
  ];

  const picked: FounderQuestion[] = [];
  const usedTopics = new Set<string>();
  for (const q of [...candidates, ...fallbacks]) {
    if (picked.length >= 4) break;
    if (usedTopics.has(q.topic)) continue;
    usedTopics.add(q.topic);
    picked.push(q);
  }

  return picked;
}

export function buildInterviewDossier(
  job: RealJob,
  candidate: CandidateResume | null,
): InterviewDossier {
  const { jobSkills, matchedSkills, missingSkills } = getJobSkillBreakdown(job, candidate);
  const usedQuestionIds = new Set<string>();

  const gapQuestions: PrepQuestion[] = [];
  const coreQuestions: PrepQuestion[] = [];

  const pushGap = (
    tpl: QuestionTemplate,
    category: PrepQuestion['category'],
    displaySkill?: string,
  ): boolean => {
    if (usedQuestionIds.has(tpl.id)) return false;
    usedQuestionIds.add(tpl.id);
    const code = `GAP-${String(gapQuestions.length + 1).padStart(2, '0')}`;
    gapQuestions.push(toPrepQuestion(tpl, code, category, displaySkill));
    return true;
  };

  const pushCore = (
    tpl: QuestionTemplate,
    category: PrepQuestion['category'],
    displaySkill?: string,
  ): boolean => {
    if (usedQuestionIds.has(tpl.id)) return false;
    usedQuestionIds.add(tpl.id);
    const code = `CORE-${String(coreQuestions.length + 1).padStart(2, '0')}`;
    coreQuestions.push(toPrepQuestion(tpl, code, category, displaySkill));
    return true;
  };

  const rankedSystemDesign = rankSystemDesignForJob(job);

  // 1. Build 4-6 Gap-Targeted Grill Questions
  // Prioritize exact missing skills from the job posting first.
  const gapSourceSkills = candidate ? missingSkills : jobSkills;
  for (const sk of gapSourceSkills) {
    if (gapQuestions.length >= 6) break;
    const domainKey = resolveDomainKey(sk);
    if (!domainKey) continue;
    const pair = DOMAIN_QUESTION_BANK[domainKey];
    const label = domainKey.toLowerCase() === sk.toLowerCase() ? domainKey : `${sk} (via ${domainKey} bank)`;
    pushGap(pair.gap, 'gap_grill', label);
  }

  // If fewer than 4 gap questions (e.g. strong resume match or concise posting),
  // add role-aligned Staff/Senior system design & deep architecture grill questions.
  for (const sd of rankedSystemDesign) {
    if (gapQuestions.length >= 4) break;
    pushGap(sd, 'system_design');
  }

  // Final safeguard if still < 4 (e.g., stack-agnostic posting)
  const fallbackGapDomains = ['Distributed Systems', 'PostgreSQL', 'AWS', 'CI/CD'];
  for (const dom of fallbackGapDomains) {
    if (gapQuestions.length >= 4) break;
    pushGap(DOMAIN_QUESTION_BANK[dom].gap, 'gap_grill');
  }

  // 2. Build 4-5 Core Stack Defense Questions
  // Prioritize overlapping matched skills (interviewers probe claimed strengths hard).
  const corePrioritySkills: string[] = candidate
    ? [
        ...matchedSkills,
        ...jobSkills.filter((s) => !matchedSkills.includes(s)),
        ...candidate.skills.filter((s) => !matchedSkills.includes(s)),
      ]
    : [...jobSkills];

  for (const sk of corePrioritySkills) {
    if (coreQuestions.length >= 5) break;
    const domainKey = resolveDomainKey(sk);
    if (!domainKey) continue;
    const pair = DOMAIN_QUESTION_BANK[domainKey];
    const label = domainKey.toLowerCase() === sk.toLowerCase() ? domainKey : `${sk} (via ${domainKey} bank)`;
    pushCore(pair.core, 'core_defense', label);
  }

  // Supplement Core Stack Defense with relevant system design if < 4
  for (const sd of rankedSystemDesign) {
    if (coreQuestions.length >= 4) break;
    pushCore(sd, 'system_design');
  }

  // Final safeguard so coreQuestions always has at least 4 deep internals questions
  const fallbackCoreDomains = ['PostgreSQL', 'Distributed Systems', 'Linux', 'SQL', 'Docker'];
  for (const dom of fallbackCoreDomains) {
    if (coreQuestions.length >= 4) break;
    pushCore(DOMAIN_QUESTION_BANK[dom].core, 'core_defense');
  }

  // 3. Context-derived Founder / CTO questions
  const founderQuestions = buildFounderQuestions(job);

  // 4. Deterministic estimated prep hours
  let rawHours = 1.0; // baseline for reviewing company product + founder questions
  for (const q of gapQuestions) {
    const base = q.category === 'gap_grill' ? 2.0 : 1.5;
    const diffBoost = q.difficulty === 'Staff' ? 0.5 : q.difficulty === 'Senior' ? 0.25 : 0;
    rawHours += base + diffBoost;
  }
  for (const q of coreQuestions) {
    const base = 0.75;
    const diffBoost = q.difficulty === 'Staff' ? 0.25 : 0;
    rawHours += base + diffBoost;
  }
  const estimatedPrepHours = Math.max(4, Math.min(24, Math.round(rawHours)));

  return {
    job,
    gapQuestions,
    coreQuestions,
    founderQuestions,
    estimatedPrepHours,
  };
}
