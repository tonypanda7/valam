import { extractStatement } from './finance'
import { pdf, type StatementIdentity } from './statement-pdf'

// Never upload a readable statement for OCR. Passwords and reconciliation
// failures must be resolved at the source, not bypassed by a model.
export async function readStatement(data: string, password?: string, identity?: StatementIdentity) {
  try {
    return { rows: await pdf(data, password, identity), usedAI: false }
  } catch (err) {
    if (
      password ||
      (err instanceof Error &&
        /password|reconcile|running balance|could not open|100 pages|multiple (accounts|banks)/i.test(
          err.message,
        ))
    )
      throw err
  }
  return { rows: await extractStatement(data, identity), usedAI: true }
}
