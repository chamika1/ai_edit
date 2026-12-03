'use client';

import { useState } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { templateIds, templates, type TemplateId } from '@/lib/templates';

export function TemplateLibrary({ disabled, apply }: { disabled: boolean; apply: (id: TemplateId) => void }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant="outline" className="secondary" disabled={disabled}><LayoutTemplate size={16} /> Browse templates</Button>
    </DialogTrigger>
    <DialogContent className="template-dialog">
      <DialogHeader>
        <DialogTitle>Templates</DialogTitle>
        <DialogDescription>Apply an editable preset to the timeline. Titles start at the playhead.</DialogDescription>
      </DialogHeader>
      <div className="template-grid">
        {templateIds.map((id) => {
          const template = templates[id];
          return <motion.button key={id} type="button" className="template-card" whileHover={{ y: -2 }} whileTap={{ scale: .985 }}
            onClick={() => { apply(id); setOpen(false); }}>
            <span className={`template-art ${template.treatment}`} aria-hidden="true"><span>Aa</span></span>
            <strong>{template.label}</strong>
            <small>{template.detail}</small>
          </motion.button>;
        })}
      </div>
    </DialogContent>
  </Dialog>;
}
