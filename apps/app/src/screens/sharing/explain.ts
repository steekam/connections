import { refusal } from '../../account/api'
import { explainFailure } from '../account/task'

export const explainSharing = (error: unknown): string => {
  const tag = refusal(error)
  if ((error as { code?: string })?.code === 'mismatch') {
    return 'Those numbers do not match. Check each one and try again. If they still do not match, do not let this person in.'
  }
  if (tag === 'PhotoSpaceFull') {
    return 'There is no room for more photos in this family. Remove a photo you no longer need. Its space is free again after 30 days.'
  }
  if (tag === 'TooManyUploadsToday') {
    return 'You have added a lot of photos today. Add this one tomorrow.'
  }
  if (tag === 'Conflict') return 'Something changed in the meantime. Try again.'
  if (tag === 'Forbidden') return 'Only a keeper can do this.'
  if (tag === 'NotFound') return 'That is no longer there. The invite may be old or used.'
  if ((error as Error)?.message === 'not-invited') {
    return 'This invite was cancelled or has run out. Do not let this person in.'
  }
  if ((error as Error)?.message === 'already-a-member') {
    return 'Someone with these safety numbers is already in the family. Do not let them in again.'
  }
  if ((error as Error)?.message === 'sync-timeout') {
    return 'Not everything has arrived yet. Check your internet and try again.'
  }
  if ((error as Error)?.message === 'sync is not running') {
    return 'Tawi is open in another tab. Close it, then try again.'
  }
  return explainFailure(error)
}
