"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatBytes } from "@/lib/format";
import { uploadFile, type UploadPhase } from "@/lib/upload";
import type { UserFile } from "@/types/api";

export interface UploadItem {
  localId: string;
  name: string;
  size: number;
  phase: UploadPhase;
  progress: number;
  file?: UserFile;
  error?: string;
}

interface Options {
  maxBytes: number;
  onUploaded?: (file: UserFile) => void;
  initial?: UserFile[];
}

/** Tracks a batch of uploads with live progress. */
export function useUploads({ maxBytes, onUploaded, initial = [] }: Options) {
  const [items, setItems] = useState<UploadItem[]>(() =>
    initial.map((file) => ({ localId: file.id, name: file.name, size: file.sizeBytes, phase: "ready", progress: 1, file })),
  );
  const controllers = useRef(new Map<string, AbortController>());
  const onUploadedRef = useRef(onUploaded);
  useEffect(() => {
    onUploadedRef.current = onUploaded;
  });

  const patch = useCallback((localId: string, value: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.localId === localId ? { ...item, ...value } : item)));
  }, []);

  const add = useCallback(
    (files: Iterable<File>) => {
      for (const file of files) {
        const localId = crypto.randomUUID();
        if (file.size > maxBytes) {
          setItems((list) => [
            ...list,
            { localId, name: file.name, size: file.size, phase: "failed", progress: 0, error: `Larger than ${formatBytes(maxBytes)}` },
          ]);
          continue;
        }
        const controller = new AbortController();
        controllers.current.set(localId, controller);
        setItems((list) => [...list, { localId, name: file.name, size: file.size, phase: "uploading", progress: 0 }]);
        uploadFile(file, (phase, progress) => patch(localId, { phase, progress }), controller.signal)
          .then((uploaded) => {
            patch(localId, {
              file: uploaded,
              phase: uploaded.status === "ready" ? "ready" : "failed",
              error: uploaded.status === "ready" ? undefined : (uploaded.note ?? "Couldn't read this file"),
            });
            onUploadedRef.current?.(uploaded);
          })
          .catch((error: Error) => {
            if (error.name === "AbortError") return;
            patch(localId, { phase: "failed", error: error.message });
          })
          .finally(() => controllers.current.delete(localId));
      }
    },
    [maxBytes, patch],
  );

  const remove = useCallback((localId: string) => {
    controllers.current.get(localId)?.abort();
    controllers.current.delete(localId);
    setItems((list) => list.filter((item) => item.localId !== localId));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  useEffect(() => {
    const active = controllers.current;
    return () => active.forEach((c) => c.abort());
  }, []);

  const busy = items.some((item) => item.phase === "uploading" || item.phase === "processing");
  const ready = items.filter((item) => item.phase === "ready" && item.file).map((item) => item.file!);

  return { items, add, remove, clear, busy, ready };
}
