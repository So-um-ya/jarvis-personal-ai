import type { MessageSource } from "@/lib/constants";

export interface Turn {
  id: string;
  role: "user" | "assistant";
  text: string;
  source: MessageSource;
  final: boolean;
  interrupted: boolean;
  createdAt: string;
}

interface Callbacks {
  /** A turn was created or its text changed. */
  update: (turn: Turn) => void;
  /** A turn produced nothing (e.g. transcription failed) and should be hidden. */
  discard: (id: string) => void;
  /** A finished turn, emitted strictly in conversation order. */
  commit: (turn: Turn) => void;
}

/**
 * Orders Realtime conversation items and releases them for persistence only
 * once every earlier item is final. User transcription can finish after the
 * assistant has already started answering, so completion order is not
 * conversation order.
 */
export class TurnTracker {
  private turns = new Map<string, Turn>();
  private order: string[] = [];

  constructor(private callbacks: Callbacks) {}

  add(id: string, role: Turn["role"], source: MessageSource, text = "", final = false) {
    if (this.turns.has(id)) return;
    const turn: Turn = {
      id,
      role,
      text,
      source,
      final,
      interrupted: false,
      createdAt: new Date().toISOString(),
    };
    this.turns.set(id, turn);
    this.order.push(id);
    this.callbacks.update(turn);
    if (final) this.flush();
  }

  append(id: string, delta: string, role: Turn["role"] = "assistant") {
    let turn = this.turns.get(id);
    if (!turn) {
      this.add(id, role, "voice");
      turn = this.turns.get(id)!;
    }
    if (turn.final) return;
    turn.text += delta;
    this.callbacks.update({ ...turn });
  }

  complete(id: string, text?: string, interrupted = false) {
    const turn = this.turns.get(id);
    if (!turn || turn.final) return;
    if (text !== undefined && text.trim()) turn.text = text;
    turn.final = true;
    turn.interrupted = interrupted;
    if (turn.text.trim()) {
      this.callbacks.update({ ...turn });
    } else {
      this.callbacks.discard(id);
    }
    this.flush();
  }

  /** Ends the session: everything still open is finalised with what it has. */
  completeAll() {
    for (const id of this.order) {
      const turn = this.turns.get(id);
      if (turn && !turn.final) {
        this.complete(id, undefined, turn.role === "assistant");
      }
    }
    this.flush();
  }

  private flush() {
    while (this.order.length) {
      const turn = this.turns.get(this.order[0]);
      if (turn && !turn.final) return;
      this.order.shift();
      if (turn) {
        this.turns.delete(turn.id);
        if (turn.text.trim()) this.callbacks.commit(turn);
      }
    }
  }
}
