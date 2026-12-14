import "server-only";
import { db } from "./db";

/** How long a crew photo of a stop is kept. After this it is deleted; the record of the stop stays. */
export const STOP_PHOTO_HOURS = 24;

/**
 * Photos don't pile up: crew photos go 24 hours after they were taken, and a customer who cancelled
 * loses all their photos once the cancel is more than a day old (so an Undo still has them).
 * Cheap to call; runs after crew taps and when a customer opens their page.
 */
/** The same cleanup, at most once every 30 minutes: called on every staff page view, so photos go on a clock, not only when the crew taps. */
export async function purgeOldPhotosSometimes(): Promise<void> {
  try {
    const sql = await db();
    const due = await sql`
      insert into settings (key, value) values ('photos_purged_at', now()::text)
      on conflict (key) do update set value = excluded.value where settings.value::timestamptz < now() - interval '30 minutes' returning 1`;
    if (due.length) await purgeOldPhotos();
  } catch (e) {
    console.error("purgeOldPhotosSometimes failed:", e);
  }
}

export async function purgeOldPhotos(): Promise<void> {
  try {
    const sql = await db();
    await sql`update services set photo = null where photo is not null and coalesce(photo_at, created_at) < now() - make_interval(hours => ${STOP_PHOTO_HOURS})`;
    const gone = await sql<{ id: number }[]>`
      update clients set cans_photo = null, cans_photo_at = null
      where cans_photo is not null and status = 'cancelled' and ended_on is not null and ended_on < current_date - 1 returning id`;
    if (gone.length) {
      const ids = gone.map((g) => g.id);
      await sql`update services set photo = null where photo is not null and client_id in ${sql(ids)}`;
      await sql`update problem_reports set photo = null where photo is not null and client_id in ${sql(ids)}`;
    }
  } catch (e) {
    console.error("purgeOldPhotos failed:", e);
  }
}
