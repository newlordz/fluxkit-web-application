import { Clock3, FileAudio, Trash2 } from "lucide-react"
import type { ProjectSummary } from "./storage.ts"

export default function ProjectLibrary({
  projects,
  onOpen,
  onNew,
  onDelete,
  onClose,
  storageNote,
}: {
  projects: ProjectSummary[]
  onOpen: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
  storageNote?: string
}) {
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
      <ul>
        {projects.length === 0 && (
          <li className="ae-empty">Nothing saved yet. Add an audio file to start.</li>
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
              <em>{project.kind === "draft" ? "Draft" : "Saved"}</em>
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
