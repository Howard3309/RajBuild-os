# Project control centre • Phases 8–11

Open **Projects → a project → Schedule & live site**. A project manager opens **Programme**, selects **Load project tasks** or adds activities, reviews the dates and selects **Publish revision**. The **Dashboard → Execution portfolio** links to the same board.

All 51 items have an implementation. The last column distinguishes calculations, database checks, browser exercises and code review. A check mark means the feature is available within the scope described. It does not certify every scenario in a live project.

## 8. Advanced scheduling

| # | Feature | Where and how | Check |
|---|---|---|---|
| 1 | ✓ Deep WBS | Programme → WBS group → parent group. Up to 64 levels with numbered rollups. | Nested groups, cycles and browser creation |
| 2 | ✓ Hour and minute scheduling | Set earliest start and work minutes. The scheduler skips closed intervals. | Minute boundaries, forward and backward arithmetic |
| 3 | ✓ Planned and actual timestamps | Gantt shows planned times. Live site shows server-clock starts and completions. | Actual timestamp replay and browser lifecycle |
| 4 | ✓ Multiple shifts | Create named day and overnight shifts, then select a shift or all shifts. | Night shift in Chrome and midnight test |
| 5 | ✓ Working-hour calendars | Edit weekdays, work windows and site holidays. | Holiday and weekend arithmetic |
| 6 | ✓ Resource calendars | Set days, shift and time off per assigned worker or machine. Availability is intersected. | Worker day off and calendar editor |
| 7 | ✓ Breaks and closures | Enter separate work windows, such as 08:00–12:00 and 13:00–17:00. | Break exclusion in duration and production |
| 8 | ✓ Recurring tasks | Add 1–366 occurrences at hourly, daily, weekly or monthly intervals. Each is editable independently. | Month ends, unique IDs, three occurrences in Chrome |
| 9 | ✓ Leads and lags | Signed working minutes on FS, SS, FF and SF links. | All four link types, negative XML lag |
| 10 | ✓ Constraints | Earliest/latest start or finish, must start/finish, or ASAP. Conflicts are flagged. | Exact constraints and late finish warning |
| 11 | ✓ Remaining duration | Override remaining minutes in the editor. Blank uses progress. The forecast keeps the planned duration for comparison. | Remaining work in a live dependency chain |
| 12 | ✓ Automatic recalculation | Editing predecessors or applying live progress recalculates successors. Circular links are rejected. | Three-step chain and cycle rejection |
| 13 | ✓ Drag Gantt | Move the navy bar, review the draft, then publish. Dependencies and working windows still apply. | Drag, verify time change and publish in Chrome |
| 14 | ✓ Network diagrams | Select nodes to trace dependent tasks and link types. | Browser trace and graph traversal |
| 15 | ✓ Excel and Project XML | Import the downloadable XLSX template or a Microsoft Project XML schedule into a draft. | XLSX round trip and namespaced XML with a lead in Chrome |

## 9. Live site and hourly monitoring

| # | Feature | Where and how | Check |
|---|---|---|---|
| 16 | ✓ Live site dashboard | Running, paused, off pace and completed today, plus event feed. | Server render and browser updates |
| 17 | ✓ Worker check-in and out | Labour managers can clock registered workers against activities. | Duplicate entry rejected, browser round trip |
| 18 | ✓ Equipment start and stop | Start an available machine and stop it against its original activity. | Machine state transitions and browser |
| 19 | ✓ Activity lifecycle | Start, pause with cause, resume, complete. | Browser workflow, rejected output during pause and after close |
| 20 | ✓ Hourly targets | Daily commitments are distributed by working minutes per hour. | Eight worked hours with lunch excluded |
| 21 | ✓ Hourly quantity | Record incremental quantities while running. The server timestamps each entry. | Server action, hourly buckets and browser |
| 22 | ✓ Live productivity | Production pace shows actual units per elapsed working hour and required rate. | Partial shift calculation |
| 23 | ✓ Equipment idle time | Mark idle, resume or stop. Active and idle minutes are clipped to the selected period. | Interval test and browser cycle |
| 24 | ✓ Intraday delays | Active projects are checked every 15 minutes. Below 90% of expected output after one working hour, or a shorter shift, sends one in-app warning per commitment. | Database notification and deduplication, production job enabled |
| 25 | ✓ Real-time updates | Project-filtered inserts refresh the board. Visibility changes and a 45-second poll cover missed messages. | Browser with a simulated WebSocket insert, production publication verified |
| 26 | ✓ Shift handover | Record outgoing shift, incoming lead, activity and notes. Review in Actions & handover. | Browser write and read, database acceptance |
| 27 | ✓ End-of-day forecast | Projects each commitment at current working-hour pace. Shows estimated finish when a rate is available. | Known rate and expected end quantity |

## 10. Daily and weekly planning

| # | Feature | Where and how | Check |
|---|---|---|---|
| 28 | ✓ Morning board | Daily plan lists lead, commitment, progress and outstanding work by day. | Server render and browser |
| 29 | ✓ Daily commitments | Set one target per activity and day. The latest revision before freeze counts. | Latest-target test, invalid work windows rejected |
| 30 | ✓ Midday review | Noon output is compared with the target through 12:00 IST. | Reviewed noon cutoff and elapsed-time tests |
| 31 | ✓ Achievement | Mean of each commitment’s completion ratio capped at 100%, keeping units separate. | Mixed partial and excess quantities yield 75% |
| 32 | ✓ Carry-forward | Expand unfinished work and carry the balance to a later open day. Earlier results are preserved. | Valid and incorrect carry amounts in database |
| 33 | ✓ Tomorrow’s readiness | Six confirmations, predecessor checks, unresolved constraints, availability and permitted stock checks. | Browser checklist and database record |
| 34 | ✓ Weekly freeze | Manager freezes the Monday-based week. New or revised commitments for it are blocked. | Browser freeze and database rejection |
| 35 | ✓ Percent Plan Complete | Frozen commitments met in full divided by frozen commitments. Separate due-to-date and full-week rates. | 1 of 2 met, no denominator and portfolio query |
| 36 | ✓ Constraint register | Assign a blocker, owner and due date. Record resolution once. | Browser entry, database owner and closure checks |
| 37 | ✓ Delay reasons | Review the count and share of recorded pauses and delays by cause. | Browser pause, database delay and chart review |
| 38 | ✓ Recovery planning | Assign corrective work to a week, owner and deadline. Track resolution. | Browser and database |
| 39 | ✓ Minutes and actions | Record meeting minutes, assign action items and retain closure notes. | Browser minutes and duplicate closure rejection |
| 40 | ✓ Week-over-week | Weekly review compares six weeks of planned, frozen, met, PPC and achievement figures. | Week boundaries and server render |

## 11. Visual monitoring

Open **Projects → a project → Visual monitoring** or **Schedule & live site → Progress**. Existing project tasks are available as a read-only preview before the first execution revision. The dashboard’s **Executive portfolio monitoring** panel opens each accessible project. The [visual calculation tests](../tests/visuals.test.ts) cover period boundaries, schedule impact, historical cutoffs, working-hour rates, countdowns and monthly totals.

| # | Feature | Where and how | Check |
|---|---|---|---|
| 41 | ✓ Shared time selector | Hour, day, week, month, quarter and project range. Live controls stay on today. Daily and weekly reviews anchor to the selected date. | Six range tests and Chrome at desktop and 390 px |
| 42 | ✓ Interactive Gantt | Change scale, filter to the window, move a bar, select an activity or fit the programme. | Bar selection, zoom to finish, fit, schedule editing and network in Chrome |
| 43 | ✓ Building elevations | The elevation stacks levels and units. Expand a percentage to inspect its work on the Gantt. | Sample location in browser and rendering review |
| 44 | ✓ Floor by trade | The matrix shows average current activity completion by floor and trade. | Trade filter and activity drill-down in Chrome |
| 45 | ✓ Labour and equipment heatmaps | Filter by resource type. Cells show active hours by time bucket and machine idle hours. Worker names require labour permission. | Browser render and clipped interval calculation |
| 46 | ✓ Delay propagation | Select unfinished work and add hypothetical working minutes. Compare successor finishes and the handover against the current forecast. Reset leaves the schedule untouched. | Chrome simulation, slack absorbed, successor-only delay and delayed handover |
| 47 | ✓ Productivity trends | The Gantt and chart share an activity. Select a point to zoom. Quantities without elapsed working time are identified separately. | Browser render and rate calculation |
| 48 | ✓ Historical forecasts | Up to 90 daily closes within the selected window load automatically. Select a date to review the historical revision and events available at that cutoff. | Historical replay excludes later events, browser history load |
| 49 | ✓ Milestone countdowns | Filter all, in-period or overdue milestones. Countdown uses the selected cutoff and the current milestone register. | Browser fixture and date logic review |
| 50 | ✓ Monthly snapshots | The daily close at 00:01 IST captures the previous day. Select a month to drill in. Rows show the latest close through the cutoff, completions and weighted PPC. | Daily close idempotency, browser sample and production job enabled |
| 51 | ✓ Executive portfolio | Search and filter visible projects by risk, activity or publication. Compare target, approved schedule forecast, execution plan, work status and seven-day PPC. | Portfolio filtering in Chrome, server rendering, database aggregates and cross-company isolation |

## Operating limits and evidence

- The versioned execution plan leaves the approved date baseline, verified quantities and payroll records intact. Loading project tasks adds missing activities and keeps their source IDs. Later date changes require an execution revision. Source dates without clock times use 08:00 and 17:00 for scheduling assumptions. The live board displays date-only source records as dates.
- Time is IST. Production reporting is for the current server hour. A commitment’s working windows are saved with it. Review commitments after calendar changes. Draft edits are local until published. Overlapping resources and infeasible dates are shown for review.
- Imports support up to 3,000 total rows and 4 MB per file. XLSX uses the first sheet. Project XML covers task outlines, local starts, durations, common constraints and activity links. Configure resources and calendars separately. Zero-duration milestones use one minute. ALAP constraints, external or summary links and native MPP files are outside this import. See Microsoft’s [predecessor link fields](https://learn.microsoft.com/en-us/office-project/xml-data-interchange/predecessorlink-element?view=project-client-2016) and [constraint types](https://learn.microsoft.com/en-us/office-project/xml-data-interchange/constrainttype-element?view=project-client-2016).
- Run `npm run check`. [Calculation tests](../tests/control.test.ts), [server and database integration](../tests/db/control-page.test.ts) and [access and transaction tests](../tests/db/rls.test.ts) cover the primary workflows. The integration test substitutes the HTTP transport and uses the migrated database with an authenticated role.
- Chrome checks used a disposable project with simulated saves. All six tabs were checked at 390 px. An independent simulated Realtime event triggered a server refresh. Production checks covered [the migration](../supabase/migrations/20261226170000_execution_control.sql), four RLS policies and publications, role access and both job schedules. No live customer project was changed for testing. Two signed-in production clients, high-volume load, and the first actual overnight history remain unverified.
