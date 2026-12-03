// Tiny pass-through to the Hevy API so the app works in the browser.
// Your API key is sent from your phone with each request and is never stored here.
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const key = req.headers["x-hevy-key"];
  if (!key) return res.status(400).json({ error: "Missing Hevy API key" });

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 10, 1), 10);

  try {
    const r = await fetch(
      `https://api.hevyapp.com/v1/workouts?page=${page}&pageSize=${pageSize}`,
      { headers: { "api-key": String(key), accept: "application/json" } }
    );
    const body = await r.text();
    res.status(r.status).setHeader("Content-Type", "application/json");
    return res.send(body);
  } catch (e) {
    return res.status(502).json({ error: "Could not reach Hevy" });
  }
};
