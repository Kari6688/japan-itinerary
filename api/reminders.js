// Builds a calendar file with two daily reminders (with alerts) until your end date.
// Open it on your iPhone and tap "Add All" to get notifications from the Calendar app.
const ok = (t) => /^\d{2}:\d{2}$/.test(t || "");
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "");

module.exports = (req, res) => {
  const q = req.query;
  const start = okDate(q.start) ? q.start : new Date().toISOString().slice(0, 10);
  const until = okDate(q.until) ? q.until : start;
  const morning = ok(q.morning) ? q.morning : "08:00";
  const evening = ok(q.evening) ? q.evening : "20:30";
  const d = (s) => s.replace(/-/g, "");
  const t = (s) => s.replace(":", "") + "00";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  const event = (uid, time, title, desc) => [
    "BEGIN:VEVENT",
    `UID:${uid}-${d(start)}@lock-in`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${d(start)}T${t(time)}`,
    "DURATION:PT10M",
    `RRULE:FREQ=DAILY;UNTIL=${d(until)}T235959`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${desc}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${title}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
  ];

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//lock-in//reminders//EN",
    "CALSCALE:GREGORIAN",
    ...event("morning", morning, "Lock in 🌱 plan your day", "Water bottle ready? Plan your workout and meals."),
    ...event("evening", evening, "Check in ✓ finish your day", "Open Lock In and tick off what you did. Missed something? That's okay."),
    "END:VCALENDAR",
  ].join("\r\n");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="lock-in-reminders.ics"');
  res.send(ics);
};
