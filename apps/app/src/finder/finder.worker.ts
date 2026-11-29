/** Name search and the relationship finder, away from the main thread so typing never waits. */
import {
  checkCouple,
  findRelationships,
  indexTree,
  type TreeId,
  type TreeIndex,
} from '@tawi/domain'
import { createSearchIndex } from '@tawi/search'
import type { Answer, Question, Reply, Request } from './protocol'
import { relationToMe } from './ties'

const search = createSearchIndex()
let treeId: TreeId | undefined
let index: TreeIndex

const answer = (question: Question): Answer => {
  switch (question.kind) {
    case 'search':
      return search.search(question.query, { limit: question.limit })
    case 'relations':
      return findRelationships(index, question.a, question.b, { maxRelationships: 8 })
    case 'couple':
      return checkCouple(index, question.a, question.b, { maxRelationships: 8 })
    case 'ties':
      return Object.fromEntries(
        question.ids.map((id) => [id, relationToMe(index, question.meId, id)]),
      )
  }
}

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  if (data.type === 'tree') {
    if (treeId && treeId !== data.treeId) search.removeTree(treeId)
    treeId = data.treeId
    index = indexTree(data.state)
    search.setTree(treeId, data.state)
    return
  }
  const reply: Reply = { id: data.id, answer: answer(data.question) }
  postMessage(reply)
})
