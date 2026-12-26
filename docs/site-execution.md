# Site execution and resources

Open a live project and choose **Site execution & resources**. Tabs and actions follow project permissions. The project calendar and approved dates come from Schedule health.

## Measure and inspect an activity

1. Add a tower and, where relevant, its block, floor and unit. Stop at any level for shared work.
2. Create a planned task without subtasks. In **Floors & activities**, choose a location, a BOQ cost head, an optional contractor, a quantity, a unit and up to 20 inspection checks. Each measured task has one fixed scope. Use separate tasks for different locations or units of measure.
3. Under **Evidence & inspections**, submit the incremental quantity and work date. For a photograph, use a JPG, PNG or WebP up to 3.5 MB and record the current device location. GPS and its accuracy describe the device at submission and do not authenticate where a file was taken. Images are resized and stored privately. A site entry can be submitted without a photo.
4. A different user with quality and task management permissions reviews the evidence, marks the passed checks and enters notes. Approval requires every check. Rejection releases the pending quantity. The verified percentage is rounded down. The first and final accepted work dates supply actual dates. Existing task dependency rules can prevent completion.
5. Each floor cell shows the mean percentage of its linked tasks, independent of their cost or duration. Expand it for details. Red flags blocked or overdue tasks.

## Daily reports

**Daily reports** builds a report for the selected IST work date from verified quantities, manual DPRs, attendance, booked hours actually worked, equipment logs and stock issues. The PDF and Excel downloads use these same records. Excel retains Unicode text. The PDF uses a Western character set and replaces unsupported characters. Photos and precise locations stay in the restricted evidence view.

The dashboard lists missing site reports for the previous seven closed calendar days. A verified measurement or a manual DPR counts as coverage. The alert excludes nonworking dates, inactive projects and dates before the project was created or started. Alerts are calculated when the page loads. No external messages are sent.

## Plan resources

- Labour managers register workers in Labour. Project managers register equipment and set daily capacity or take it out of service.
- Under **Resources & look-ahead**, choose a worker or machine, open task, start date and hours. Levelling fills free hours within the approved task window, skipping holidays and days off. It uses eight planned hours per worker per day and the individual machine capacity. The search spans at most 1,096 calendar days. Uncheck levelling for a single day. Insufficient capacity cancels the whole booking request.
- Existing bookings stay fixed when a schedule changes. Review flagged rows and cancel and rebook unused hours. Positive labour hours require matching attendance. Once actual hours are recorded, the booking is locked.
- The four-week view uses rolling seven-day windows from the selected date. Workload is based on booked hours, including work on other tasks for the same registered resource within the project.
- Inventory managers define a requirement for each task and stock item. Issue stock through that requirement to attribute consumption to the task. General inventory issues remain unallocated. Variance is issued quantity minus the planned quantity scaled by task progress. Shortage uses current on-hand stock once in need-date order. It excludes future purchase receipts.
- Contractor productivity divides accepted quantity by the actual worker-hours recorded on that contractor's task. Zero hours show as awaiting hours.
