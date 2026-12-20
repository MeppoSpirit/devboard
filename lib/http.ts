import { NextResponse } from "next/server";
import { BoardError } from "./board";

export async function handle<T>(fn: () => Promise<T>) {
  try {
    return NextResponse.json(await fn());
  } catch (e) {
    const status = e instanceof BoardError ? e.status : 500;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}
