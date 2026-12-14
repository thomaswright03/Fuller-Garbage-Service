import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { purgeOldPhotos, purgeOldPhotosSometimes } from "@/lib/photos";
import { addCustomer, addUser, wipe } from "./helpers";

beforeEach(wipe);

const PIC = "data:image/jpeg;base64,AAAA";

describe("photos don't pile up", () => {
  it("a crew photo is deleted 24 hours after it was taken, and the stop itself stays", async () => {
    const sql = await db();
    const crew = await addUser("employee", "ava");
    const c = await addCustomer({ cans_photo: PIC });
    await sql`insert into services (client_id, user_id, service_date, kind, cans, status, photo, photo_at) values
      (${c}, ${crew}, '2026-12-09', 'out', 2, 'done', ${PIC}, now() - interval '25 hours'),
      (${c}, ${crew}, '2026-12-09', 'in', 2, 'done', ${PIC}, now() - interval '23 hours')`;
    await purgeOldPhotos();
    const rows = await sql<{ kind: string; has: boolean }[]>`select kind, (photo is not null) as has from services order by kind`;
    expect(rows).toEqual([{ kind: "in", has: true }, { kind: "out", has: false }]);
    // The door knocker's photo of an active customer is always kept.
    const [k] = await sql<{ has: boolean }[]>`select (cans_photo is not null) as has from clients where id = ${c}`;
    expect(k.has).toBe(true);
  });

  it("a cancelled customer's photos go once the cancel is more than a day old, so Undo still has them", async () => {
    const sql = await db();
    const crew = await addUser("employee", "ava");
    const fresh = await addCustomer({ cans_photo: PIC, status: "cancelled", ended_on: sql`current_date` });
    const old = await addCustomer({ cans_photo: PIC, status: "cancelled", ended_on: sql`current_date - 3` });
    await sql`insert into services (client_id, user_id, service_date, kind, cans, status, photo, photo_at) values (${old}, ${crew}, '2026-12-09', 'out', 2, 'done', ${PIC}, now())`;
    await purgeOldPhotos();
    const rows = await sql<{ id: number; has: boolean }[]>`select id, (cans_photo is not null) as has from clients order by id`;
    expect(rows).toEqual([{ id: fresh, has: true }, { id: old, has: false }]);
    const [s] = await sql<{ has: boolean }[]>`select (photo is not null) as has from services`;
    expect(s.has).toBe(false);
  });

  it("the page-view cleanup runs at most once every 30 minutes", async () => {
    const sql = await db();
    const crew = await addUser("employee", "ava");
    const c = await addCustomer();
    const old = (day: string) => sql`insert into services (client_id, user_id, service_date, kind, cans, status, photo, photo_at) values (${c}, ${crew}, ${day}, 'out', 2, 'done', ${PIC}, now() - interval '25 hours')`;
    const left = async () => (await sql`select 1 from services where photo is not null`).length;
    await old("2026-12-08");
    await purgeOldPhotosSometimes();
    expect(await left()).toBe(0);
    await old("2026-12-09");
    await purgeOldPhotosSometimes();
    expect(await left()).toBe(1);
    await sql`update settings set value = (now() - interval '31 minutes')::text where key = 'photos_purged_at'`;
    await purgeOldPhotosSometimes();
    expect(await left()).toBe(0);
  });
});
