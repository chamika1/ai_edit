'use client';

import { type ComponentProps, type FormEvent, useState } from 'react';
import { PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function ToolButton({ label, className, children, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon-sm" aria-label={label} className={`icon ${className ?? ''}`} {...props}>{children}</Button>
    </TooltipTrigger>
    <TooltipContent sideOffset={7}>{label}</TooltipContent>
  </Tooltip>;
}

export function ProjectName({ name, ready, disabled, save }: {
  name?: string; ready: boolean; disabled: boolean; save: (name: string) => void;
}) {
  const displayName = name || 'Untitled project';
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(displayName);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.trim()) {
      save(draft.trim());
      setOpen(false);
    }
  }
  return <Dialog open={open} onOpenChange={(value) => {
    if (value) setDraft(displayName);
    setOpen(value);
  }}>
    <DialogTrigger asChild>
      <Button variant="ghost" className="project-title" disabled={disabled || !ready} aria-label={`Rename project, ${displayName}`}>
        <span className="project-name-text">{displayName}</span>
        <PencilLine size={13} className="project-pencil" />
      </Button>
    </DialogTrigger>
    <DialogContent className="rename-dialog">
      <DialogHeader>
        <DialogTitle>Rename project</DialogTitle>
        <DialogDescription>The name is saved with your project.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="rename-form">
        <label htmlFor="project-name">Project name</label>
        <input id="project-name" autoComplete="off" value={draft} maxLength={90} onChange={(event) => setDraft(event.target.value)} />
        <DialogFooter>
          <Button type="submit" disabled={!draft.trim()}>Save name</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function WorkspaceMode({ desktop, ready }: { desktop: boolean; ready: boolean }) {
  return <span className="workspace-mode"><span className={ready ? 'mode-indicator' : 'mode-indicator pending'} /> {desktop ? 'On this device' : 'Local workspace'}</span>;
}
