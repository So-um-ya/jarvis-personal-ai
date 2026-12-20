import "server-only";
import OpenAI from "openai";
import { getServerEnv } from "@/lib/env/server";

let client: OpenAI | undefined;

export function getOpenAI() {
  if (!client) {
    client = new OpenAI({ apiKey: getServerEnv().OPENAI_API_KEY });
  }
  return client;
}
