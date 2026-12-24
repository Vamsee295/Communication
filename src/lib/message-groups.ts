/** Messages are put on and taken off the page this many at a time. */
export const GROUP_SIZE = 20;

export type MessageGroup = {
  /** Id of its first message. */
  key: string;
  /** Position of its first message in the whole list. */
  start: number;
  size: number;
};

/**
 * Splits a list into groups that keep their edges as messages are added before, between or after:
 * a group that kept changing would have to be measured again and again.
 * `starts` remembers where groups begin and is updated in place.
 */
export function groupMessages(list: { id: string }[], starts: Set<string>): MessageGroup[] {
  const groups: MessageGroup[] = [];
  list.forEach(({ id }, i) => {
    const current = groups.at(-1);
    if (!current || current.size >= GROUP_SIZE || starts.has(id)) {
      starts.add(id);
      groups.push({ key: id, start: i, size: 1 });
    } else {
      current.size += 1;
    }
  });
  return groups;
}
