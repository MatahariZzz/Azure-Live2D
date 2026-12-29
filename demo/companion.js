// Rules behind conversations, special days, automatic character changes, new students and lobby music.
// Pure functions, tested by scripts/test_companion.js.
(() => {
  const minutes = (at) => { const m = /^(\d{1,2}):(\d{2})$/.exec(at || ""); return m && m[1] < 24 && m[2] < 60 ? m[1] * 60 + Number(m[2]) : null; };
  const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // The part of the day that `now` falls in. Before the first start time it is still last night. `key` names this one occurrence.
  function currentSlot(slots, now) {
    const sorted = (slots || []).map((s, index) => ({ ...s, index, start: minutes(s.at) })).filter((s) => s.start !== null).sort((a, b) => a.start - b.start);
    if (!sorted.length) return null;
    const clock = now.getHours() * 60 + now.getMinutes(), slot = sorted.findLast((s) => s.start <= clock);
    if (slot) return { ...slot, key: `${day(now)} ${slot.at}` };
    const last = sorted[sorted.length - 1], before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return { ...last, key: `${day(before)} ${last.at}` };
  }

  // Next character of a shuffled round: everybody appears once before anyone returns, and never twice in a row.
  function pickNext(pool, current, bag, random = Math.random) {
    const others = [...new Set(pool)].filter((id) => id !== current);
    if (!others.length) return { id: null, bag: [] };
    let left = bag.filter((id) => others.includes(id));
    if (!left.length) left = others;
    const id = left[Math.floor(random() * left.length)];
    return { id, bag: left.filter((other) => other !== id) };
  }

  // A new character for one part of the day: nobody returns before all of that mood have had a turn. Fewer than four to choose from would soon repeat, so then everybody with the mood counts.
  function pickForDay(chosen, everybody, current, memory, random = Math.random) {
    const pool = (chosen.length > 3 ? chosen : everybody).filter((id) => id !== current), { id, bag } = pickNext(pool, memory?.last, memory?.left || [], random);
    return { id, memory: { last: id, left: bag } };
  }

  // The file named after the lobby's own track, else one called "default", else the first.
  function matchTrack(files, title) {
    const plain = (s) => s.toLowerCase().normalize("NFKD").replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}]+/gu, "");
    const want = plain(title || "");
    return (want && files.find((f) => plain(f).includes(want))) || files.find((f) => plain(f) === "default") || files[0] || null;
  }

  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  // "January 30th" as the "01-30" that calendars and settings use.
  function monthDay(text) {
    const m = /^([a-z]+)\s+(\d{1,2})/i.exec(text || ""), month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
    return month ? `${String(month).padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
  }
  const today = (now) => day(now).slice(5);
  // Born on 29 February: celebrated on the 28th when there is no 29th.
  const isDay = (date, now) => Boolean(date) && (date === today(now) || (date === "02-29" && today(now) === "02-28" && new Date(now.getFullYear(), 1, 29).getMonth() !== 1));
  const daysUntil = (date, now) => {
    if (!date) return 999;
    const [m, d] = date.split("-").map(Number), start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let next = new Date(now.getFullYear(), m - 1, d);
    if (next < start) next = new Date(now.getFullYear() + 1, m - 1, d);
    return Math.round((next - start) / 86400000);
  };

  // The days for which the game has its own lobby lines.
  function season(now) {
    const d = today(now);
    return d === "10-31" ? "UILobbyHalloween" : d === "12-24" || d === "12-25" ? "UILobbyXmas" : d >= "01-01" && d <= "01-03" ? "UILobbyNewYear" : "";
  }
  const dayPart = (now) => { const h = now.getHours(); return h < 4 ? "late" : h < 10 ? "morning" : h < 15 ? "noon" : h < 18 ? "evening" : h < 23 ? "night" : "late"; };

  // The game records one topic as several clips (…_1, …_2) with the same group. They belong together, in the order of the data.
  function topicsOf(voices, ...prefixes) {
    return prefixes.flatMap((prefix) => [...Map.groupBy(voices.filter((v) => v.g.startsWith(prefix)), (v) => v.g).values()]);
  }
  // The clip and everything the character still has to say after it.
  const restOf = (voices, clip) => { const topic = topicsOf(voices, "").find((t) => t.includes(clip)); return topic ? topic.slice(topic.indexOf(clip)) : [clip]; };

  // What to open a conversation with. `met` is false the first time a character is shown.
  function greeting(voices, { now, birthday, userBirthday, met = true, random = Math.random }) {
    const any = (prefix) => { const t = topicsOf(voices, ...[prefix].flat()); return t[Math.floor(random() * t.length)]; };
    const options = [[userBirthday && "UILobbyUserBDay", "user"], [birthday && "UILobbyStudentBDay", "student"], [season(now), "season"], [!met && "CharacterGetIdle", "first"], [["UILobbyEnter", "UIEventEnter"], "hello"]];
    for (const [prefix, kind] of options) { const parts = prefix && any(prefix); if (parts) return { kind, parts }; }
    return null;
  }

  // Students that the public data knows and this app does not, in the shape of students.json.
  const LOBBY_GROUPS = /^(UILobby(Enter|Idle|StudentBDay|UserBDay|Halloween|Xmas|NewYear)|RelationshipUp|CafeIdle|CharacterGetIdle)/;
  function newStudents(known, upstream, voices, names = {}) {
    const have = new Set(known.map((s) => s.id)), skip = new Set(["hoshino_battle_dealer"]);
    return Object.values(upstream).filter((s) => s.PathName && !have.has(s.PathName.toLowerCase()) && !skip.has(s.PathName.toLowerCase())).map((s) => {
      const id = s.PathName.toLowerCase(), plain = String(s.Name || id).replace(/\s*\(.*$/, ""), family = known.find((k) => k.name.replace(/\s*\(.*$/, "") === plain);
      const lines = ["Lobby", "Normal"].flatMap((c) => voices[s.Id]?.[c] || []).filter((v) => v.AudioClip && LOBBY_GROUPS.test(v.Group || ""));
      return {
        id, sid: s.Id, name: s.Name || id, base: family?.base || id.split("_")[0], school: s.School || "ETC", schoolName: names.School?.[s.School] || s.School || "",
        club: names.Club?.[s.Club] || s.Club || "", cv: s.CharacterVoice || "", bday: s.Birthday || "", star: s.StarGrade || 3, bgm: names.BGM?.[s.MemoryLobbyBGM] || "",
        voices: lines.map((v) => ({ g: v.Group, c: v.AudioClip, t: v.Transcription || "" })), added: true,
      };
    });
  }

  // The alarm is due from its minute on; a page in the background may be woken only once a minute.
  function alarmDue(at, now, done) {
    const start = minutes(at), late = now.getHours() * 60 + now.getMinutes() - start;
    return start !== null && late >= 0 && late <= 2 && done !== `${day(now)} ${at}`;
  }
  const alarmKey = (at, now) => `${day(now)} ${at}`;

  // Which file of a slideshow is on now, and for how many milliseconds more. The same clock keeps every window on the same one.
  function slideAt(files, seconds, now) {
    const span = Math.max(5, seconds) * 1000;
    return { file: files[Math.floor(now / span) % files.length], left: span - (now % span) };
  }

  const api = { alarmDue, alarmKey, slideAt, currentSlot, pickNext, pickForDay, matchTrack, minutes, monthDay, isDay, daysUntil, season, dayPart, topicsOf, restOf, greeting, newStudents };
  if (typeof module !== "undefined") module.exports = api;
  else window.AzureCompanion = api;
})();
