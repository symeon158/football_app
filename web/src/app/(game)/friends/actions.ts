"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { toUserMessage } from "@/lib/errors";
import { createClient, getUserId } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validation/auth";
import { friendCodeOf } from "@/lib/validation/friends";

export type FriendResult = { ok: boolean; message?: string };

const refused = (code: string): FriendResult => ({ ok: false, message: toUserMessage({ message: code }) });
const together = (name: string): FriendResult => ({ ok: true, message: `You and ${name} are friends now.` });

/** A friend's code (or the link with it) or a manager's name: one field for all. The database functions decide who may do what. */
export async function addFriend(text: string): Promise<FriendResult> {
  const typed = z.string().trim().min(1).max(300).safeParse(text);
  if (!typed.success) return { ok: false, message: "Type a friend's code or manager name." };
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const supabase = await createClient(), code = friendCodeOf(typed.data);
  if (code) {
    const { data: name, error } = await supabase.rpc("add_friend", { p_code: code });
    if (!error) {
      refresh();
      return together(name);
    }
    if (error.message !== "FRIEND_CODE_NOT_FOUND") return { ok: false, message: toUserMessage(error) };
  }
  // (A name can look like a code.)
  const name = usernameSchema.safeParse(typed.data.replace(/^@/, ""));
  if (!name.success) return { ok: false, message: code ? toUserMessage({ message: "FRIEND_CODE_NOT_FOUND" }) : "That is neither a friend code (8 letters and digits) nor a manager name." };
  const r = await askFriend(name.data);
  return !r.ok && code && r.message === toUserMessage({ message: "MANAGER_NOT_FOUND" }) ? { ok: false, message: "There is no such friend code, and no manager with this name." } : r;
}

/** By name: a request, or friends at once when the other one has asked already. */
export async function askFriend(username: string): Promise<FriendResult> {
  const name = usernameSchema.safeParse(username);
  if (!name.success) return refused("MANAGER_NOT_FOUND");
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { data, error } = await (await createClient()).rpc("ask_friend", { p_username: name.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return data === "friends" ? together(name.data) : { ok: true, message: `${name.data} has your request now. You are friends as soon as they say yes.` };
}

/** From the page behind a friend's link. */
export async function acceptLink(code: string): Promise<FriendResult> {
  const c = friendCodeOf(String(code));
  if (!c) return refused("FRIEND_CODE_NOT_FOUND");
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { error } = await (await createClient()).rpc("add_friend", { p_code: c });
  if (error) return { ok: false, message: toUserMessage(error) };
  redirect("/friends");
}

export async function answerFriend(userId: string, yes: boolean): Promise<FriendResult> {
  const id = z.uuid().safeParse(userId);
  if (!id.success) return refused("REQUEST_NOT_FOUND");
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { error } = await (await createClient()).rpc("answer_friend", { p_user: id.data, p_yes: yes === true });
  refresh(); // (also when it was taken back in the meantime)
  return error ? { ok: false, message: toUserMessage(error) } : { ok: true };
}

/** Ends a friendship, or takes one's own request back. */
export async function removeFriend(userId: string): Promise<FriendResult> {
  const id = z.uuid().safeParse(userId);
  if (!id.success) return refused("MANAGER_NOT_FOUND");
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { error } = await (await createClient()).rpc("remove_friend", { p_user: id.data });
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}

/** The old code and link lead nowhere any more. */
export async function renewCode(): Promise<FriendResult> {
  if (!(await getUserId())) return refused("NOT_AUTHENTICATED");
  const { error } = await (await createClient()).rpc("renew_friend_code");
  if (error) return { ok: false, message: toUserMessage(error) };
  refresh();
  return { ok: true };
}
