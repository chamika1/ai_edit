'use client';

import { type ComponentProps, type FormEvent, useState } from 'react';
import { CornerDownLeft, PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { FPS, timecode } from '@/lib/project';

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

export function TimeJump({ frame, disabled, seek }: { frame: number; disabled: boolean; seek: (frame: number) => void }) {
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState('');
  const [invalid, setInvalid] = useState(false);
  function jump(event: FormEvent) {
    event.preventDefault();
    const parts = time.trim().split(':');
    if (parts.length > 3 || parts.some((part) => !/^\d+(?:\.\d+)?$/.test(part))) {
      setInvalid(true);
      return;
    }
    seek(parts.reduce((result, part) => result * 60 + Number(part), 0) * FPS);
    setOpen(false);
  }
  return <Popover open={open} onOpenChange={(value) => {
    if (value) { setTime(timecode(frame).slice(0, -3)); setInvalid(false); }
    setOpen(value);
  }}>
    <PopoverTrigger asChild>
      <button className="clock-jump" disabled={disabled} title="Jump to timeline time" aria-label="Jump to timeline time"><b>{timecode(frame)}</b></button>
    </PopoverTrigger>
    <PopoverContent className="time-jump-popover" align="start" side="top" sideOffset={8} aria-label="Jump to timeline time">
      <form onSubmit={jump}>
        <label htmlFor="jump-time">Jump to time</label>
        <div>
          <input id="jump-time" value={time} autoComplete="off" aria-invalid={invalid}
            onFocus={(event) => event.currentTarget.select()} onChange={(event) => { setTime(event.target.value); setInvalid(false); }} />
          <Button type="submit" size="icon-sm" aria-label="Go to time"><CornerDownLeft size={15} /></Button>
        </div>
        {invalid ? <small role="alert">Enter a valid time.</small> : <small>Seconds, MM:SS, or HH:MM:SS</small>}
      </form>
    </PopoverContent>
  </Popover>;
}
