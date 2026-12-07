import { Clock3, FileAudio, Trash2 } from "lucide-react"
import type { ProjectSummary } from "./storage.ts"

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function ProjectLibrary({
  projects,
  onOpen,
  onNew,
  onDelete,
  onClose,
  storageNote,
  storage,
}: {
  projects: ProjectSummary[]
  onOpen: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
  storageNote?: string
  storage?: { usage: number; quota: number } | null
}) {
  const nearlyFull = storage && storage.quota > 0 && storage.usage / storage.quota >= 0.8
  return (
    <div className="ae-library" role="dialog" aria-label="Your audio projects">
      <header className="ae-library-head">
        <h3>Your projects</h3>
        <button type="button" className="ae-ghost" onClick={onClose}>
          Close
        </button>
      </header>
      <button type="button" className="ae-primary" onClick={onNew}>
        New project
      </button>
      {nearlyFull && (
        <div className="ae-manage" role="status" aria-label="Manage storage">
          <strong>Browser storage is nearly full</strong>
          <p>
            {formatBytes(storage.usage)} of {formatBytes(storage.quota)} used ({Math.round(
              (storage.usage / storage.quota) * 100,
            )}
            %). Delete the projects you no longer need; sizes are shown below.
          </p>
        </div>
      )}
      <ul>
        {projects.length === 0 && (
          <li className="ae-empty">No saved projects yet. Add an audio file, then press Save — it will appear here.</li>
        )}
        {projects.map((project) => (
          <li key={project.id}>
            <button type="button" className="ae-project" onClick={() => onOpen(project.id)}>
              <FileAudio size={18} aria-hidden />
              <span>
                <strong>{project.name || "Untitled draft"}</strong>
                <small>
                  <Clock3 size={12} aria-hidden /> {new Date(project.updatedAt).toLocaleString()}
                </small>
              </span>
              <em>
                {project.kind === "draft" ? "Draft" : "Saved"} · {formatBytes(project.size)}
              </em>
            </button>
            <button
              type="button"
              className="ae-ghost"
              aria-label={`Delete ${project.name || "draft"}`}
              onClick={() => onDelete(project.id)}
            >
              <Trash2 size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {storageNote && <p className="ae-storage-note">{storageNote}</p>}
    </div>
  )
}
