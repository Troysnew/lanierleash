// GET /dog-friendly/            -> every town we cover, with counts
// GET /dog-friendly/<town>/     -> one town: every dog-friendly place by type, upcoming events, and short Q&A.
// Built on the server so search engines and AI tools can read the whole list without running scripts.
import { publishedPlaces, CATS, catBadge } from "./_lib/places.js";
import { publishedEvents } from "./_lib/events.js";
import { slug, miles, addDays, fmtShort, timeRange } from "./_lib/content.js";
import { esc } from "./_lib/templates.js";
import { shell, sendHtml } from "./_lib/page.js";
import { eventId } from "./event.js";
import { siteUrl, etParts, log } from "./_lib/util.js";

const MIN = 4; // towns with fewer places get folded into "nearby" links instead of their own page
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const BADGE = { venue: "Venue confirmed", official: "Official rule", readers: "Readers say yes", unconfirmed: "Unconfirmed" };
const GROUPS = [
  ["food", "Restaurants, coffee and patios", ["restaurant", "coffee"]],
  ["drinks", "Breweries and wineries", ["brewery", "winery"]],
  ["outdoors", "Parks, trails and lake access", ["park", "trail", "lake"]],
  ["dogparks", "Dog parks", ["dogpark"]],
  ["shops", "Pet stores and shops", ["shop"]],
  ["stays", "Dog-friendly hotels", ["stay"]],
];
export const baseTown = (t) => String(t || "").replace(/\s*\(.*\)\s*$/, "").trim();
const checked = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? `${MON[+iso.slice(5, 7) - 1].slice(0, 3)} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}` : "");
const list = (a) => (a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const ruleShort = (r) => String(r || "").replace(/[.\s]*$/, "");

export function towns(places) {
  const by = new Map();
  for (const p of places) {
    if (p.status === "nodogs" || !p.town) continue;
    const t = baseTown(p.town), k = slug(t);
    if (!by.has(k)) by.set(k, { slug: k, name: t, places: [] });
    by.get(k).places.push(p);
  }
  for (const t of by.values()) {
    const ll = t.places.filter((p) => p.lat !== "" && !isNaN(+p.lat));
    t.lat = ll.length ? ll.reduce((a, p) => a + +p.lat, 0) / ll.length : null;
    t.lng = ll.length ? ll.reduce((a, p) => a + +p.lng, 0) / ll.length : null;
  }
  return [...by.values()].filter((t) => t.places.length >= MIN).sort((a, b) => b.places.length - a.places.length);
}

const card = (p) => `<a class="nearby" href="/places/${encodeURIComponent(p.id)}/"><span class="cat cb">${catBadge(p.category)}</span><span><b>${esc(p.name)}</b><small>${esc(ruleShort(p.dog_rule) || "Dog rule not posted, call ahead")}</small><small class="tw">${esc(BADGE[p.status] || "")}${checked(p.checked) ? " · checked " + checked(p.checked) : ""}</small></span></a>`;

function notFound(res) {
  return sendHtml(res, 404, shell({ title: "Town not found · Lanier Leash", description: "We don't have a page for that town yet.", path: "/dog-friendly/", noindex: true, current: "places",
    body: `<section class="page-hero"><div class="wrap"><span class="eyebrow">Towns</span><h1>We don't cover that town yet</h1><p class="lede"><a href="/dog-friendly/">See the towns we cover</a>, or <a href="/submit/?type=place">tell us about a spot</a>.</p></div></section>` }), "public, s-maxage=60");
}

function index(res, all) {
  const body = `<section class="page-hero"><div class="wrap"><p class="crumbs"><a href="/places/">Places</a> › Towns</p><span class="eyebrow">Towns</span><h1>Dog-friendly places by town</h1>
<p class="lede">Restaurants, breweries, parks, trails, lake access and hotels that welcome dogs around Lake Lanier and north metro Atlanta, sorted by town. Every listing shows the dog rule and when we last checked it.</p></div></section>
<section class="blk" style="padding-top:8px"><div class="wrap"><div class="towngrid">${all.map((t) => `<a class="towncard" href="/dog-friendly/${t.slug}/"><b>${esc(t.name)}</b><small>${t.places.length} places</small></a>`).join("")}</div>
<p class="note" style="margin-top:22px">Looking for somewhere else? <a href="/places/">Search every place on the map</a>, or <a href="/submit/?type=place">tell us about a spot we're missing</a>.</p></div></section>`;
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: "Dog-friendly places by town", itemListElement: all.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${siteUrl()}/dog-friendly/${t.slug}/`, name: `Dog-friendly places in ${t.name}, GA` })) };
  return sendHtml(res, 200, shell({ title: "Dog-friendly places by town near Lake Lanier · Lanier Leash", description: "Dog-friendly restaurants, breweries, parks, trails and hotels in Cumming, Gainesville, Roswell, Alpharetta, Dahlonega and more, with the dog rule checked.", path: "/dog-friendly/", current: "places", body,
    head: `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>` }));
}

export default async function handler(req, res) {
  const q = req.query || {};
  let places, events;
  try {
    [places, events] = await Promise.all([publishedPlaces().then((x) => x.places), publishedEvents(etParts().date).then((x) => x.events).catch(() => [])]);
  } catch (e) { log("town page failed", e.message); return sendHtml(res, 503, "<p>Please try again in a minute.</p>", "no-store"); }
  const all = towns(places);
  const key = String(q.town || "").toLowerCase().replace(/\/+$/, "");
  if (!key) return index(res, all);
  const t = all.find((x) => x.slug === key);
  if (!t) return notFound(res);

  const today = etParts().date, S = siteUrl(), url = `${S}/dog-friendly/${t.slug}/`;
  const byCat = (cats) => t.places.filter((p) => cats.includes(p.category)).sort((a, b) => (a.status === "unconfirmed") - (b.status === "unconfirmed") || a.name.localeCompare(b.name));
  const groups = GROUPS.map(([k, label, cats]) => ({ k, label, items: byCat(cats) })).filter((g) => g.items.length);
  const evs = events.filter((e) => baseTown(e.town) === t.name && e.date <= addDays(today, 60)).slice(0, 8);
  const near = t.lat == null ? [] : all.filter((x) => x !== t && x.lat != null).map((x) => ({ ...x, mi: miles({ lat: t.lat, lng: t.lng }, x.lat, x.lng) })).sort((a, b) => a.mi - b.mi).slice(0, 6);
  const count = (cats) => t.places.filter((p) => cats.includes(p.category)).length;
  const parts = [[["restaurant", "coffee"], "place to eat or grab coffee", "places to eat or grab coffee"], [["brewery", "winery"], "brewery or winery", "breweries and wineries"], [["park", "trail", "lake"], "park or trail", "parks, trails and lake spots"], [["dogpark"], "dog park", "dog parks"], [["shop"], "pet store", "pet stores and shops"], [["stay"], "hotel", "hotels"]]
    .map(([c, one, many]) => [count(c), one, many]).filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  const confirmed = t.places.filter((p) => p.status === "venue" || p.status === "official").length;

  // Short Q&A from the listings themselves (no claims beyond what each listing says).
  const names = (cats, n = 4) => byCat(cats).slice(0, n).map((p) => p.name);
  const faq = [];
  if (count(["restaurant", "coffee", "brewery", "winery"])) {
    const n = count(["restaurant", "coffee", "brewery", "winery"]);
    faq.push([`Which restaurants and breweries in ${t.name} allow dogs?`, `We list ${n} in ${t.name}, including ${list(names(["restaurant", "coffee", "brewery", "winery"]))}. Dogs are usually limited to the patio or outdoor tables, so check each listing for the exact rule.`]);
  }
  if (count(["dogpark"])) faq.push([`Is there a dog park in ${t.name}?`, `Yes: ${list(names(["dogpark"], 6))}. Each listing has the park's own rules, such as vaccine or registration requirements.`]);
  if (count(["park", "trail", "lake"])) faq.push([`Where can I walk my dog in ${t.name}?`, `Try ${list(names(["park", "trail", "lake"]))}. Leashes are required at most parks and trails here; the listing for each one shows the posted rule.`]);
  if (count(["stay"])) {
    const s = byCat(["stay"]).slice(0, 3).map((p) => `${p.name} (${ruleShort(p.dog_rule).replace(/;.*$/, "")})`);
    faq.push([`Are there dog-friendly hotels in ${t.name}?`, `Yes. ${list(s)}. Pet fees and weight limits change, so confirm with the hotel when you book.`]);
  }
  if (evs.length) faq.push([`What dog events are coming up in ${t.name}?`, `${list(evs.slice(0, 3).map((e) => `${e.title} (${fmtShort(e.date)})`))}${evs.length > 3 ? ` and ${evs.length - 3} more` : ""}. See the events calendar for times and the dog rule at each.`]);

  const title = `Dog-friendly places in ${t.name}, GA · Lanier Leash`;
  const description = `${t.places.length} dog-friendly restaurants, parks, trails and more in ${t.name}, GA, each with the dog rule and the date we last checked it.`;
  const body = `<section class="page-hero"><div class="wrap"><p class="crumbs"><a href="/places/">Places</a> › <a href="/dog-friendly/">Towns</a> › ${esc(t.name)}</p>
<span class="eyebrow">${esc(t.name)}, GA</span><h1>Dog-friendly places in ${esc(t.name)}</h1>
<p class="lede">${t.places.length} spots in ${esc(t.name)} where your dog is welcome: ${esc(list(parts))}. ${confirmed ? `${confirmed} have the rule confirmed by the venue or posted on its own site. ` : ""}Each listing shows the dog rule and when we last checked it.</p>
<div class="acts"><a class="btn btn-coral" href="/places/?q=${encodeURIComponent(t.name.toLowerCase())}&amp;r=35">See them on the map</a><a class="btn btn-out" href="/events/">Dog events nearby</a></div></div></section>
<section class="blk" style="padding-top:4px"><div class="wrap">
${groups.map((g) => `<h2 class="h2s" id="${g.k}">${esc(g.label)} <small class="muted">${g.items.length}</small></h2><div class="nearlist">${g.items.map(card).join("")}</div>`).join("\n")}
${evs.length ? `<h2 class="h2s" id="events">Dog events in ${esc(t.name)}</h2><div class="nearlist">${evs.map((e) => `<a class="nearby" href="/events/${eventId(e)}/"><span class="cat cb"><img class="cbadge" src="/img/icons/events-calendar-96.webp" alt="" width="40" height="40"></span><span><b>${esc(e.title)}</b><small>${esc(fmtShort(e.date))} · ${esc(timeRange(e))}${e.venue ? " · " + esc(e.venue) : ""}</small></span></a>`).join("")}</div>` : ""}
${faq.length ? `<h2 class="h2s" id="questions">Questions about ${esc(t.name)} with a dog</h2><div class="faq">${faq.map(([qq, a]) => `<h3>${esc(qq)}</h3><p>${esc(a)}</p>`).join("")}</div>` : ""}
${near.length ? `<h2 class="h2s">Nearby towns</h2><div class="towngrid">${near.map((x) => `<a class="towncard" href="/dog-friendly/${x.slug}/"><b>${esc(x.name)}</b><small>${x.places.length} places · ${Math.round(x.mi)} mi</small></a>`).join("")}</div>` : ""}
<p class="note" style="margin-top:24px">Know a dog-friendly spot in ${esc(t.name)} we're missing? <a href="/submit/?type=place">Tell us about it</a>. Own one? <a href="/submit/?type=claim">Claim your free listing</a>.</p>
</div></section>`;

  const ld = [
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Places", item: `${S}/places/` }, { "@type": "ListItem", position: 2, name: "Towns", item: `${S}/dog-friendly/` }, { "@type": "ListItem", position: 3, name: t.name, item: url }] },
    { "@context": "https://schema.org", "@type": "ItemList", name: `Dog-friendly places in ${t.name}, GA`, numberOfItems: t.places.length, itemListElement: groups.flatMap((g) => g.items).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${S}/places/${encodeURIComponent(p.id)}/`, name: p.name })) },
    faq.length && { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([qq, a]) => ({ "@type": "Question", name: qq, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ].filter(Boolean);
  const head = ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("\n");
  return sendHtml(res, 200, shell({ title, description, path: `/dog-friendly/${t.slug}/`, body, head, current: "places" }));
}
