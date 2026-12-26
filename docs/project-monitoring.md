# Project monitoring

Apply migration `20261226120000_project_monitoring.sql` before releasing the matching app. It adds a calendar, frozen schedule versions, progress observations, actual dates and typed links. Existing links retain finish-to-start with zero lag. No historical dates are inferred from old task edits.

## First project setup

1. Open a live project and expand **Calendar, baselines and actual dates** under **Schedule health**.
2. A project manager chooses working weekdays and lists holidays as ISO dates. The default is seven working days. Changing this calendar affects forecasts and schedule proposals. Existing approved bars stay fixed. If a new holiday invalidates a link, adjust the approved schedule first.
3. Add tasks, assign dates and connect predecessors. Choose finish-to-start, start-to-start, finish-to-finish or start-to-finish. Lag is 0–365 working days. Finish-to-start begins on the next working day, plus lag. Summary links apply to every child.
4. The company owner enters a name and locks the baseline. A new version preserves the earlier one. The first version is the default comparison. Each version stores tasks, links, the project target and the working calendar.
5. Update task progress as work happens. Status changes record dates in India time. Managers can correct actual dates on started leaf tasks. Enter both dates for completed work. Historical dates require site records.
6. Use **Schedule health** on the dashboard to find delays and open the project. Review red activities and arrows in **Tracking Gantt**. The existing editable task list and approval workflow remain below it.

## Reading the numbers

- The forecast uses the last expected task finish as handover. It respects approved earliest starts and dependencies. Remaining work equals the approved working duration times the incomplete fraction, rounded up to at least one day for open tasks. It assumes blocked work can resume at the next working opportunity. Resource limits and unrecorded work can move the real finish.
- The forward and backward passes calculate total float until forecast handover and free float until an immediate successor would move. Both use working days. Unfinished activities with zero total float are critical. Calendar-day variance against the target is separate. A negative variance means early delivery.
- The grey bar shows the selected baseline, or current scheduled dates before the first capture. The second bar runs from actual or predicted start to actual or predicted finish. Missing historical completion dates fall back to scheduled dates with a review warning.
- The S-curve uses the selected baseline's leaf activities and frozen working-day weights. Planned work is spread evenly over those days. The reported curve begins at capture and uses recorded progress changes. Correcting a date does not backdate progress observations. New scope is excluded until a new baseline is selected. Removed work retains its last recorded percentage.
- The original project progress indicator still uses current calendar durations. The fixed-weight comparison can differ. Neither measure certifies quantities or costs.
