"use client";

import React, { useId, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "destructive" | "default";
  requireText?: string;
  loading?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "destructive",
  requireText,
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [typedText, setTypedText] = useState("");
  const [internalLoading, setInternalLoading] = useState(false);
  const inputId = useId();

  const busy = loading || internalLoading;
  const textMatched = !requireText || typedText.trim() === requireText;

  function handleOpenChange(next: boolean) {
    if (busy) return;
    if (!next) {
      setTypedText("");
    }
    onOpenChange(next);
  }

  async function handleConfirm() {
    if (!textMatched || busy) return;
    setInternalLoading(true);
    try {
      await onConfirm();
      setTypedText("");
      onOpenChange(false);
    } finally {
      setInternalLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {requireText && (
          <div className="space-y-1.5 py-1">
            <Label htmlFor={inputId} className="text-xs text-muted-foreground">
              Type <span className="font-mono font-semibold text-foreground">{requireText}</span> to confirm
            </Label>
            <Input
              id={inputId}
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={requireText}
              autoComplete="off"
              disabled={busy}
            />
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            onClick={() => void handleConfirm()}
            disabled={!textMatched || busy}
          >
            {busy ? "Working..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
