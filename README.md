# Intent — daily focus planner

A small, dependency-free planner built around daily intentions and focus. Pages: **Daily**, **Weekly**, **Monthly** and **Yearly goals**.

## Running it

No build step. Open `index.html` in a browser.

## Pages

- **Daily**: intention, gratitude and top 3 priorities (with subtasks) always sit in the top row. Below them are the schedule, brain dump, 25/5 focus timer, routines, chores, fuel & movement, highlights and evening reflection. Four views choose what shows below the top row:
  - **All** (default): everything
  - **Plan**: schedule, brain dump, routines, chores, fuel
  - **Focus**: schedule, brain dump, focus timer, chores, highlights
  - **Reflect**: reflection, highlights, routines, fuel
- **Weekly**: stats, a theme, a review, the seven days, and the week's highlights.
- **Monthly**: the calendar in the middle, coloured by each day's reflection, with goals on the left, and the review and highlights on the right. Click a day to open it.
- **Yearly goals**: goals with a progress slider and notes.

On desktop the navigation is a left sidebar. On smaller screens it opens from the ☰ button.

Light and dark themes follow the system setting until you choose one.

## Files

- `index.html`: page structure and the Daily cards. `data-modes` on a card lists the views it appears in, besides All.
- `styles.css`: themes, layout and breakpoints
- `app.js`: saved data, timer and rendering

## Data

Everything is stored in the browser's `localStorage` under `intent-planner-v2`, so it stays on this device and in this browser. Clearing site data erases it. **Export data** in the sidebar downloads a JSON copy; there is no import yet.

Days saved by the first version (`intent-planner-v1`) are carried over automatically.

The running timer resets when the page reloads. Finished focus blocks are saved.
