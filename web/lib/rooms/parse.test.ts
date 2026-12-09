import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { makePdf } from "@/test/pdf";
import { extractInlineRolls, inlineShortlistFromNotice, intradayFromPages, parseRoomPdf, parseShortlistPdf, roomsFromPages, shortlistFromPages, type TextItem } from "./parse";

// A cell at (x, y); width roughly as a PDF export lays it out.
const cell = (str: string, x: number, y: number): TextItem => ({ str, x, y, w: str.length * 5.5, h: 9.8 });
const row = (y: number, ...cells: [string, number][]) => cells.map(([s, x]) => cell(s, x, y));

/** The sample's layout: two Roll No / Room No tables side by side, header on each page. */
const sideBySide = (top: number, rows: [string, string, string, string][]) => [
  ...row(top, ["Roll No", 135], ["Room No", 210], ["Roll No", 368], ["Room No", 442]),
  ...rows.flatMap(([r1, m1, r2, m2], i) => row(top - 15.4 * (i + 1), [r1, 126], [m1, 215], [r2, 359], [m2, 447])),
];

describe("roomsFromPages", () => {
  it("reads a test shortlist without rooms as the roll numbers on it", () => {
    // A shortlist PDF: serial, roll number, name, department; no room column (CDC posts rooms later, or never).
    const page = [
      ...row(700, ["S. No.", 60], ["Roll No.", 100], ["Name", 200], ["Department", 400]),
      ...row(685, ["1", 62], ["21CS30018", 100], ["Asha Kumari", 200], ["Computer Science", 400]),
      ...row(670, ["2", 62], ["22ae30002", 100], ["Ravi Sen", 200], ["Aerospace", 400]),
    ];
    expect(roomsFromPages([page]).rows).toEqual([
      { roll: "21CS30018", room: "" },
      { roll: "22AE30002", room: "" },
    ]);
  });

  it("keeps only the rooms when a list has them, never a roll-only row", () => {
    const page = sideBySide(727, [["21CH30068", "NR 221", "23CS10040", "NR 222"]]);
    expect(roomsFromPages([page]).rows.every((r) => r.room)).toBe(true);
  });

  it("reads two tables side by side", () => {
    const page = sideBySide(727, [
      ["21CH30068", "NR 221", "23CS10040", "NR 222"],
      ["22AE3AI03", "NC 341", "23CS72P04", "NR 221"],
    ]);
    expect(roomsFromPages([page]).rows).toEqual([
      { roll: "21CH30068", room: "NR 221" },
      { roll: "23CS10040", room: "NR 222" },
      { roll: "22AE3AI03", room: "NC 341" },
      { roll: "23CS72P04", room: "NR 221" },
    ]);
  });

  it("skips a name column and serial numbers by the header", () => {
    const page = [
      ...row(700, ["S. No.", 60], ["Roll Number", 100], ["Name", 200], ["Room", 400]),
      ...row(685, ["1", 62], ["21CS30018", 100], ["Asha Kumari 2", 200], ["V1", 405]),
      ...row(670, ["2", 62], ["22ae30002", 100], ["Ravi Sen", 200], ["NR 322", 405]),
    ];
    expect(roomsFromPages([page]).rows).toEqual([
      { roll: "21CS30018", room: "V1" },
      { roll: "22AE30002", room: "NR 322" },
    ]);
  });

  it("joins a room split into several items", () => {
    const page = [...row(700, ["Roll No", 100], ["Room No", 200]), ...row(685, ["21CS30018", 95], ["NR", 205], ["221", 219])];
    expect(roomsFromPages([page]).rows).toEqual([{ roll: "21CS30018", room: "NR 221" }]);
  });

  it("carries the columns to a page without a header", () => {
    const first = [...row(700, ["Roll No", 100], ["Room No", 200]), ...row(685, ["21CS30018", 95], ["NR 221", 205])];
    const second = row(700, ["22AE30002", 95], ["NC 241", 205]);
    expect(roomsFromPages([first, second]).rows.map((r) => r.roll)).toEqual(["21CS30018", "22AE30002"]);
  });

  it("without a header, takes the first room-like cell after each roll number, and skips rows it can't tell", () => {
    const page = [
      ...row(700, ["1", 40], ["21CS30018", 60], ["NR 221", 150], ["2", 260], ["22AE30002", 280], ["NC 241", 370]),
      ...row(685, ["3", 40], ["23CS10040", 60], ["Asha Kumari", 150], ["Kalidas Auditorium", 250]),
      ...row(670, ["4", 40], ["23CS10041", 60], ["Room 7", 150]),
    ];
    expect(roomsFromPages([page]).rows).toEqual([
      { roll: "21CS30018", room: "NR 221" },
      { roll: "22AE30002", room: "NC 241" },
      { roll: "23CS10041", room: "Room 7" },
    ]);
  });

  it("without a header, never takes a panel, slot or time for a room: an interview shortlist lists rolls only", () => {
    const page = [
      ...row(700, ["21CS30018", 60], ["Asha Kumari", 150], ["Panel 2", 300]),
      ...row(685, ["22AE30002", 60], ["Ravi Sen", 150], ["Slot 1", 300], ["10:30 AM", 380]),
      ...row(670, ["23CS10040", 60], ["Batch B2", 150]),
    ];
    expect(roomsFromPages([page]).rows).toEqual(["21CS30018", "22AE30002", "23CS10040"].map((roll) => ({ roll, room: "" })));
  });

  it("never reads a hall of residence as a room: a shortlist with a Hall column lists rolls only", () => {
    const page = [
      ...row(700, ["Roll No", 60], ["Name", 150], ["Hall", 300], ["Department", 400]),
      ...row(685, ["21CS30018", 55], ["Asha Kumari", 150], ["RK", 305], ["CSE", 405]),
      ...row(670, ["22AE30002", 55], ["Ravi Sen", 150], ["LLR", 305], ["AE", 405]),
    ];
    expect(roomsFromPages([page]).rows).toEqual([
      { roll: "21CS30018", room: "" },
      { roll: "22AE30002", room: "" },
    ]);
  });

  it("prefers the Room column over a hall of residence or venue column", () => {
    const hall = [
      ...row(700, ["Roll No", 60], ["Name", 150], ["Hall", 300], ["Room No", 400]),
      ...row(685, ["21CS30018", 55], ["Asha Kumari", 150], ["RK", 305], ["NR 221", 405]),
    ];
    const venue = [
      ...row(700, ["Roll No", 60], ["Venue", 200], ["Room", 400]),
      ...row(685, ["21CS30018", 55], ["Nalanda", 200], ["NC 341", 405]),
    ];
    const hallOnly = [...row(700, ["Roll No", 60], ["Exam Hall", 200]), ...row(685, ["21CS30018", 55], ["Hall 3", 205])];
    expect(roomsFromPages([hall]).rows).toEqual([{ roll: "21CS30018", room: "NR 221" }]);
    expect(roomsFromPages([venue]).rows).toEqual([{ roll: "21CS30018", room: "NC 341" }]);
    expect(roomsFromPages([hallOnly]).rows).toEqual([{ roll: "21CS30018", room: "Hall 3" }]);
  });

  it("ignores titles, footers and malformed roll numbers", () => {
    const page = [
      ...row(760, ["Test Room Allocation - Amazon", 150]),
      ...row(700, ["Roll No", 100], ["Room No", 200]),
      ...row(685, ["21CS3001", 95], ["NR 221", 205]),
      ...row(670, ["21CS30019", 95], ["", 205]),
      ...row(655, ["21CS30020", 95], ["NR 223", 205]),
      ...row(40, ["Page 1 of 14", 300]),
    ];
    expect(roomsFromPages([page]).rows).toEqual([{ roll: "21CS30020", room: "NR 223" }]);
  });

  it("keeps the first room when a roll number appears twice", () => {
    const page = [
      ...row(700, ["Roll No", 100], ["Room No", 200]),
      ...row(685, ["21CS30018", 95], ["NR 221", 205]),
      ...row(670, ["21CS30018", 95], ["NR 222", 205]),
      ...row(655, ["21CS30018", 95], ["NR 221", 205]),
    ];
    const out = roomsFromPages([page]);
    expect(out.rows).toEqual([{ roll: "21CS30018", room: "NR 221" }]);
    expect(out.conflicts).toBe(1);
  });

  it("stops at the row limit", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(700 - i * 15, [`21CS3${String(i).padStart(4, "0")}`, 95], ["NR 221", 205]));
    const page = [...row(715, ["Roll No", 100], ["Room No", 200]), ...rows.flat()];
    expect(roomsFromPages([page], { maxRows: 10 }).rows).toHaveLength(10);
  });
});

describe("shortlistFromPages", () => {
  it("reads a multi-company multi-column interview shortlist including merged company headers", async () => {
    // Mirrors the 28 Nov MULTIPLE COMPANIES PDF: Plutus Research spans two role columns.
    const page1 = [
      ...row(
        740,
        ["Brevan Howard", 50],
        ["ITC", 145],
        ["Zanskar", 225],
        ["Plutus Research", 345], // centered over cols at x=310 and x=400
        ["Goldman Sachs", 490],
      ),
      ...row(
        720,
        ["Graduate Trainee", 45],
        ["Assistant, Technical", 130],
        ["Infrastructure Dev", 215],
        ["Quant Analyst", 305],
        ["Trading Systems", 395],
        ["Quant Strategist", 485],
      ),
      ...row(700, ["22AE3AI04", 55], ["22CH30056", 140], ["22CS30002", 225], ["22CS30014", 310], ["22CS30011", 400], ["23IE10046", 490]),
      ...row(685, ["22CS30011", 55], ["22CH30058", 140], ["22CS30011", 225], ["23CS10003", 310], ["23CS10003", 400]),
    ];
    const entries = shortlistFromPages([page1]);
    expect(entries).toEqual([
      { company: "Brevan Howard", role: "Graduate Trainee", roll: "22AE3AI04" },
      { company: "ITC", role: "Assistant, Technical", roll: "22CH30056" },
      { company: "Zanskar", role: "Infrastructure Dev", roll: "22CS30002" },
      { company: "Plutus Research", role: "Quant Analyst", roll: "22CS30014" },
      { company: "Plutus Research", role: "Trading Systems", roll: "22CS30011" },
      { company: "Goldman Sachs", role: "Quant Strategist", roll: "23IE10046" },
      { company: "Brevan Howard", role: "Graduate Trainee", roll: "22CS30011" },
      { company: "ITC", role: "Assistant, Technical", roll: "22CH30058" },
      { company: "Zanskar", role: "Infrastructure Dev", roll: "22CS30011" },
      { company: "Plutus Research", role: "Quant Analyst", roll: "23CS10003" },
      { company: "Plutus Research", role: "Trading Systems", roll: "23CS10003" },
    ]);

    const pdf = makePdf([
      [
        { x: 50, y: 740, text: "Brevan Howard" },
        { x: 345, y: 740, text: "Plutus Research" },
        { x: 45, y: 720, text: "Graduate Trainee" },
        { x: 305, y: 720, text: "Quant Analyst" },
        { x: 395, y: 720, text: "Trading Systems" },
        { x: 55, y: 700, text: "22CS30011" },
        { x: 310, y: 700, text: "22CS30014" },
        { x: 400, y: 700, text: "22CS30011" },
      ],
    ]);
    const parsed = await parseShortlistPdf(pdf);
    expect(parsed).toEqual({
      entries: [
        { company: "Brevan Howard", role: "Graduate Trainee", roll: "22CS30011" },
        { company: "Plutus Research", role: "Quant Analyst", roll: "22CS30014" },
        { company: "Plutus Research", role: "Trading Systems", roll: "22CS30011" },
      ],
      pages: 1,
    });
  });

  it("reads a single-company shortlist with the fallback company name", () => {
    const page = [
      ...row(700, ["S. No.", 60], ["Roll No.", 120], ["Name", 220]),
      ...row(685, ["1", 62], ["21CS30018", 120], ["Asha Kumari", 220]),
      ...row(670, ["2", 62], ["22AE30002", 120], ["Ravi Sen", 220]),
    ];
    expect(shortlistFromPages([page], "ACCENTURE AEH")).toEqual([
      { company: "ACCENTURE AEH", role: "", roll: "21CS30018" },
      { company: "ACCENTURE AEH", role: "", roll: "22AE30002" },
    ]);
  });
});

describe("intradayFromPages", () => {
  it("reads vertically-centered multi-line Intraday sheets and ignores POC numbers", () => {
    const page: TextItem[] = [
      ...row(760, ["Mode", 35], ["Company", 120], ["Profile", 290], ["POC", 455], ["POC Number", 535], ["Reporting Room", 630], ["Alloted Rooms", 740]),
      // 1-line row
      ...row(740, ["Online", 35], ["EDELWEISS GLOBAL MARKETS", 95], ["C++ Developer", 270], ["Nikhita, Aditya", 440], ["8770035884", 535], ["TC 341", 650], ["TC 342 - TC 348", 740]),
      // 2-line vertically centered row: Company/Room sit between top & bottom profile lines
      ...row(724, ["Quant Research and Trading Analyst - India", 210]),
      ...row(718, ["Online", 35], ["QUANTBOX RESEARCH", 105], ["Hardik, Arpita", 440], ["8177018092", 535], ["TR 321", 650], ["TR 322 - TR 328", 740]),
      ...row(712, ["Core Engineering Analyst - Bangalore", 220]),
      // 3-line vertically centered row with wrapped Company name
      ...row(698, ["Quantitative Researcher", 250]),
      ...row(694, ["QI-CAP INVESTMENTS", 110]),
      ...row(688, ["Online", 35], ["Hardware Engineer", 260], ["Ritvik, Neev", 445], ["9480360231", 535], ["TR 421", 650], ["TR 422 - TR 428", 740]),
      ...row(682, ["PRIVATE LIMITED", 115]),
      ...row(678, ["C++ Developer", 270]),
      // 1-line row
      ...row(660, ["Offline", 35], ["D. E. SHAW INDIA", 115], ["Technology Developer", 255], ["Aditya", 450], ["9325468252", 535], ["TR 121", 650], ["TR 122 - TR 128", 740]),
    ];
    expect(intradayFromPages([page])).toEqual([
      { mode: "Online", company: "EDELWEISS GLOBAL MARKETS", profile: "C++ Developer", reportingRoom: "TC 341", allottedRooms: "TC 342 - TC 348" },
      {
        mode: "Online",
        company: "QUANTBOX RESEARCH",
        profile: "Quant Research and Trading Analyst - India · Core Engineering Analyst - Bangalore",
        reportingRoom: "TR 321",
        allottedRooms: "TR 322 - TR 328",
      },
      {
        mode: "Online",
        company: "QI-CAP INVESTMENTS PRIVATE LIMITED",
        profile: "Quantitative Researcher · Hardware Engineer · C++ Developer",
        reportingRoom: "TR 421",
        allottedRooms: "TR 422 - TR 428",
      },
      { mode: "Offline", company: "D. E. SHAW INDIA", profile: "Technology Developer", reportingRoom: "TR 121", allottedRooms: "TR 122 - TR 128" },
    ]);
  });

  it("reads top-aligned multi-line Intraday tables too", () => {
    const page: TextItem[] = [
      ...row(760, ["Mode", 50], ["Company", 130], ["Profile", 240], ["Reporting Room", 400], ["Allotted Rooms", 500]),
      ...row(740, ["Offline", 50], ["Squarepoint Capital", 130], ["Desk Quant Analyst", 240], ["TR 221", 400], ["TR 222 - TR 228", 500]),
      ...row(726, ["Quantitative Researcher", 240]),
      ...row(705, ["Online", 50], ["Brevan Howard", 130], ["Graduate Trainee", 240], ["TR 301", 400], ["TR 302", 500]),
    ];
    expect(intradayFromPages([page])).toEqual([
      {
        mode: "Offline",
        company: "Squarepoint Capital",
        profile: "Desk Quant Analyst · Quantitative Researcher",
        reportingRoom: "TR 221",
        allottedRooms: "TR 222 - TR 228",
      },
      { mode: "Online", company: "Brevan Howard", profile: "Graduate Trainee", reportingRoom: "TR 301", allottedRooms: "TR 302" },
    ]);
  });

  it("ignores adjacent WhatsApp/unknown columns, strips URLs from rooms, and keeps tight 2-line profiles intact", () => {
    const page: TextItem[] = [
      ...row(760, ["Mode", 35], ["Company", 120], ["Profile", 260], ["Reporting Room", 420], ["WhatsApp Group", 560]),
      // 1-line row
      ...row(740, ["Offline", 35], ["MICROSOFT", 120], ["Applied Scientist", 260], ["TC 121", 420], ["https://chat.whatsapp.com/abc123", 540]),
      // Tightly-spaced 2-line vertically centered row (halfTop = 3.5pt)
      ...row(722.5, ["Trading Systems Developer", 260]),
      ...row(719, ["Online", 35], ["PLUTUS RESEARCH", 120], ["TC 311 https://chat.whatsapp.com/xyz789", 420]),
      ...row(715.5, ["Quantitative Analyst", 260]),
    ];
    expect(intradayFromPages([page])).toEqual([
      { mode: "Offline", company: "MICROSOFT", profile: "Applied Scientist", reportingRoom: "TC 121", allottedRooms: "" },
      {
        mode: "Online",
        company: "PLUTUS RESEARCH",
        profile: "Trading Systems Developer · Quantitative Analyst",
        reportingRoom: "TC 311",
        allottedRooms: "",
      },
    ]);
  });
});

describe("inlineShortlistFromNotice", () => {
  it("extracts concatenated ERP grid roll numbers and role from extended shortlists", () => {
    const concatenated = inlineShortlistFromNotice({
      company: "D. E. SHAW",
      content: "PFB the extended shortlist for D. E. Shaw for Analyst:22CS3002823CS1005122EC3AI18CDC, IIT Kharagpur",
    });
    expect(concatenated).toEqual([
      { company: "D. E. SHAW", role: "Analyst", roll: "22CS30028" },
      { company: "D. E. SHAW", role: "Analyst", roll: "23CS10051" },
      { company: "D. E. SHAW", role: "Analyst", roll: "22EC3AI18" },
    ]);

    const multiline = inlineShortlistFromNotice({
      company: "D.E. Shaw",
      content: "PFB the extended shortlist for D. E. Shaw for Analyst:22ME3FP4923MA10029CDC, IIT Kharagpur",
      body: "PFB the extended shortlist for D. E. Shaw for Analyst:\n\n22ME3FP49\n23MA10029\n\nCDC, IIT Kharagpur",
    });
    expect(multiline).toEqual([
      { company: "D.E. Shaw", role: "Analyst", roll: "22ME3FP49" },
      { company: "D.E. Shaw", role: "Analyst", roll: "23MA10029" },
    ]);
  });

  it("ignores phone numbers and leaves role empty when not stated", () => {
    expect(extractInlineRolls("POC: Khush (+91 9922168000) 22ME3FP49")).toEqual(["22ME3FP49"]);
    expect(
      inlineShortlistFromNotice({
        company: "Goldman Sachs",
        content: "PFB the extended shortlist for Goldman Sachs: 22ME3FP49",
      }),
    ).toEqual([{ company: "Goldman Sachs", role: "", roll: "22ME3FP49" }]);
    expect(
      inlineShortlistFromNotice({
        company: "Eternal",
        content: "PFB the shortlist for Eternal (DS role)22ME3FP49",
      }),
    ).toEqual([{ company: "Eternal", role: "DS role", roll: "22ME3FP49" }]);
  });
});

describe("parseRoomPdf", () => {
  it("rejects bytes that aren't a PDF", async () => {
    await expect(parseRoomPdf(new TextEncoder().encode("<html>login</html>"))).resolves.toEqual({ error: "not_pdf" });
  });

  const table = (rolls: string[]) => [
    { x: 100, y: 700, text: "Roll No" },
    { x: 200, y: 700, text: "Room No" },
    ...rolls.flatMap((roll, i) => [
      { x: 95, y: 685 - i * 15, text: roll },
      { x: 205, y: 685 - i * 15, text: `NR ${221 + i}` },
    ]),
  ];

  it("reads a room list out of a real PDF file", async () => {
    const out = await parseRoomPdf(makePdf([table(["21CS30018", "22AE3AI03"]), table(["23CS10040"])]));
    expect(out).toEqual({
      rows: [
        { roll: "21CS30018", room: "NR 221" },
        { roll: "22AE3AI03", room: "NR 222" },
        { roll: "23CS10040", room: "NR 221" },
      ],
      conflicts: 0,
      pages: 2,
    });
  });

  it("refuses a small file that unpacks to far more than any room list", async () => {
    const bomb = makePdf([table(["21CS30018"])], { extraStream: Buffer.alloc(40 * 1024 * 1024, 0x20) });
    expect(bomb.byteLength).toBeLessThan(200_000);
    await expect(parseRoomPdf(bomb)).resolves.toEqual({ error: "too_large" });
  });

  it("gives up on a file that takes too long to read, and stops reading it", async () => {
    // 40 pages drawing one content stream of 3,000 copies of the table: small to send, slow to read.
    const slow = makePdf(Array.from({ length: 40 }, () => table(["21CS30018"])), { repeat: 3000, sharedContent: true });
    expect(slow.byteLength).toBeLessThan(200_000);
    const started = Date.now();
    await expect(parseRoomPdf(slow, { timeoutMs: 300 })).resolves.toEqual({ error: "timeout" });
    expect(Date.now() - started).toBeLessThan(5000);
    // Reading has stopped: the process is idle again soon after.
    await new Promise((r) => setTimeout(r, 500));
    const cpu = process.cpuUsage();
    await new Promise((r) => setTimeout(r, 1000));
    const used = process.cpuUsage(cpu);
    expect((used.user + used.system) / 1000).toBeLessThan(500);
  });

  const SAMPLE = "../spikes/rooms/Amazon Test Room Allocation.pdf";
  it.skipIf(!existsSync(SAMPLE))("reads every row of a real CDC room list", async () => {
    const out = await parseRoomPdf(new Uint8Array(await readFile(SAMPLE)));
    if ("error" in out) throw new Error(out.error);
    expect(out.pages).toBe(14);
    // Every roll number printed in the file (counted from its text separately).
    expect(out.rows).toHaveLength(1179);
    expect(out.conflicts).toBe(0);
    expect(out.rows.every((r) => /^\d{2}[A-Z]{2}[0-9A-Z]{5}$/.test(r.roll) && /^N[RC] \d{3}$/.test(r.room))).toBe(true);
    expect(new Set(out.rows.map((r) => r.roll)).size).toBe(out.rows.length);
  });
});
