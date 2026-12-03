# Lock In

A private, one-person 75-day tracker (Dec 3 → Mar 11). It's a web app you add to your iPhone home screen.

- **Today**: day number on a post-it, streak, 5 daily tasks with a photo for each, gentle end-of-day check-in
- **Food**: calorie and protein counter with meal photos, weekly meal-prep plan, grocery list
- **Progress**: weight log with a chart, progress photos with a first-vs-latest comparison
- **Days**: a post-it grid of every day in the challenge
- **Hevy**: paste your Hevy API key (Hevy Pro → Settings → Developer) and workouts of 45+ minutes tick the workout task automatically
- **Reminders**: adds two daily alerts to the iPhone Calendar app
- **Private**: all data stays on your phone (IndexedDB). No accounts, no database. Use Settings → Export now and then to back up.

## Structure

```
public/   the app (plain HTML/CSS/JS, no build step)
api/      two small Vercel functions: Hevy pass-through, calendar reminders
```

Hosted free on Vercel. Open the site in Safari → Share → **Add to Home Screen**.
