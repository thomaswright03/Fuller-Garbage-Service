"use client";
import { eraseClient } from "@/app/actions";
import { confirmSubmit } from "@/components/Ask";

/** Wipes a deleted customer for good, after an in-app "are you sure". */
export default function EraseCustomer({ id, name }: { id: number; name: string }) {
  return (
    <form action={eraseClient} onSubmit={confirmSubmit(`Erase ${name} for good? Their details, payments and history are wiped and can't be brought back.`, { yes: "Erase for good", danger: true })}>
      <input type="hidden" name="id" value={id} />
      <button className="btn-danger w-full">Erase for good</button>
    </form>
  );
}
