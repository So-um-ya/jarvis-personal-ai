"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/client-api";
import { LIMITS } from "@/lib/constants";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Conversation } from "@/types/api";
import { useConversations } from "./conversations-provider";

export function ConversationList({ onNavigate }: { onNavigate?: () => void }) {
  const { conversations } = useConversations();
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState<Conversation | null>(null);

  if (!conversations.length) {
    return (
      <p className="px-3 py-2 text-[13px] leading-relaxed text-subtle-foreground">
        Conversations you start appear here.
      </p>
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-px" aria-label="Conversation history">
        {conversations.map((conversation) => (
          <ConversationItem
            key={conversation.id}
            conversation={conversation}
            onNavigate={onNavigate}
            onRename={() => setRenaming(conversation)}
            onDelete={() => setDeleting(conversation)}
          />
        ))}
      </ul>
      <RenameDialog conversation={renaming} onClose={() => setRenaming(null)} />
      <DeleteDialog conversation={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}

function ConversationItem({
  conversation,
  onNavigate,
  onRename,
  onDelete,
}: {
  conversation: Conversation;
  onNavigate?: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const pathname = usePathname();
  const href = `/chat/${conversation.id}`;
  const active = pathname === href;

  return (
    <li className="group/item relative">
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex flex-col gap-0.5 rounded-lg px-3 py-2 pr-9 outline-none transition-colors",
          "hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-surface-2",
        )}
      >
        <span
          className={cn(
            "truncate text-[13px]",
            active ? "text-foreground" : "text-muted-foreground group-hover/item:text-foreground",
          )}
        >
          {conversation.title ?? "Untitled conversation"}
        </span>
        <span className="font-mono text-[10.5px] text-subtle-foreground" suppressHydrationWarning>
          {formatRelative(conversation.updatedAt)}
        </span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Options for ${conversation.title ?? "untitled conversation"}`}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onSelect={onRename}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function RenameDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation | null;
  onClose: () => void;
}) {
  const { replace } = useConversations();
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!conversation) return;
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
    if (!title) return;
    setSaving(true);
    try {
      replace(await api.renameConversation(conversation.id, title));
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={conversation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
          </DialogHeader>
          <Input
            name="title"
            aria-label="Conversation title"
            defaultValue={conversation?.title ?? ""}
            maxLength={LIMITS.conversationTitle}
            required
            autoFocus
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation | null;
  onClose: () => void;
}) {
  const { remove } = useConversations();
  const pathname = usePathname();
  const router = useRouter();

  async function confirm() {
    if (!conversation) return;
    try {
      await api.deleteConversation(conversation.id);
      remove(conversation.id);
      if (pathname === `/chat/${conversation.id}`) router.push("/chat");
      toast.success("Conversation deleted");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  return (
    <AlertDialog open={conversation !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
          <AlertDialogDescription>
            “{conversation?.title ?? "Untitled conversation"}” and all of its messages will be
            permanently removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
