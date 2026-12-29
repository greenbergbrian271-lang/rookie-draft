export async function GET(req: Request) {
  try {
    const u = new URL(req.url),
      league = u.searchParams.get("league"),
      draft = u.searchParams.get("draft");
    if (!league && !draft) return Response.json({ error: "league or draft is required" }, { status: 400 });
    const base = "https://api.sleeper.app/v1/";
    const urls = draft
      ? [base + "draft/" + draft, base + "draft/" + draft + "/picks"]
      : [
          base + "league/" + league,
          base + "league/" + league + "/rosters",
          base + "league/" + league + "/users",
          base + "league/" + league + "/drafts",
        ];
    const data = await Promise.all(
      urls.map(async x => {
        const r = await fetch(x, { next: { revalidate: 300 } });
        if (!r.ok) throw new Error("Sleeper returned " + r.status);
        return r.json();
      }),
    );
    return Response.json(
      draft
        ? { draft: data[0], picks: data[1] }
        : { league: data[0], rosters: data[1], users: data[2], drafts: data[3] },
    );
  } catch (e: any) {
    return Response.json({ error: "Could not load Sleeper data", detail: e?.message }, { status: 502 });
  }
}
