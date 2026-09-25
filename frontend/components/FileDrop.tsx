"use client";

import { useState } from "react";
import { UploadCloud } from "lucide-react";

/** Drag-and-drop or click-to-choose file field, styled to match the app instead of the browser's default. */
export default function FileDrop({
  accept,
  file,
  onFile,
  hint,
}: {
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  hint: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files?.[0] || null); }}
      className={`flex flex-col items-center justify-center text-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-7 cursor-pointer transition-colors ${
        over ? "border-clinical bg-clinical/[0.06]" : "border-line hover:border-clinical/50 hover:bg-ink/[0.02]"
      }`}
    >
      <span className="w-10 h-10 rounded-full bg-clinical/10 text-clinical flex items-center justify-center">
        <UploadCloud size={18} strokeWidth={1.75} />
      </span>
      {file ? (
        <>
          <span className="text-sm font-medium text-ink break-all">{file.name}</span>
          <span className="text-xs text-muted">{(file.size / 1024).toFixed(0)} KB · click to choose a different file</span>
        </>
      ) : (
        <>
          <span className="text-sm font-medium text-ink">Drop a file here, or <span className="text-clinical">browse</span></span>
          <span className="text-xs text-muted">{hint}</span>
        </>
      )}
      <input type="file" accept={accept} className="sr-only" onChange={(e) => onFile(e.target.files?.[0] || null)} />
    </label>
  );
}
