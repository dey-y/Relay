export type SplitDirection = 'horizontal' | 'vertical';

export type LayoutNode =
  | { kind: 'leaf'; slotId: string }
  | {
      kind: 'split';
      direction: SplitDirection;
      first: LayoutNode;
      second: LayoutNode;
      ratio: number;
    };

export interface LayoutRect {
  left: number;
  top: number;
  width: number;
  height: number;
  borderRight: boolean;
  borderBottom: boolean;
}

export type PanelDropZone =
  | 'center'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'edge-top'
  | 'edge-bottom'
  | 'edge-left'
  | 'edge-right';

export function makeLeaf(slotId: string): LayoutNode {
  return { kind: 'leaf', slotId };
}

export function countLeaves(node: LayoutNode | null): number {
  if (!node) return 0;
  if (node.kind === 'leaf') return 1;
  return countLeaves(node.first) + countLeaves(node.second);
}

export function insertAuto(
  tree: LayoutNode | null,
  newSlotId: string,
  preferredTargetId: string | null = null,
): LayoutNode {
  if (!tree) return makeLeaf(newSlotId);

  if (tree.kind === 'leaf') {
    return {
      kind: 'split',
      direction: 'horizontal',
      first: tree,
      second: makeLeaf(newSlotId),
      ratio: 0.5,
    };
  }

  // Hyprland-style dwindle: split the preferred/rightmost leaf perpendicularly to its parent
  const targetId = preferredTargetId && containsLeaf(tree, preferredTargetId)
    ? preferredTargetId
    : rightmostLeafId(tree);

  return splitLeafPerpendicular(tree, targetId, newSlotId, 'horizontal');
}

function containsLeaf(node: LayoutNode, slotId: string): boolean {
  if (node.kind === 'leaf') return node.slotId === slotId;
  return containsLeaf(node.first, slotId) || containsLeaf(node.second, slotId);
}

function rightmostLeafId(node: LayoutNode): string {
  if (node.kind === 'leaf') return node.slotId;
  return rightmostLeafId(node.second);
}

function splitLeafPerpendicular(
  node: LayoutNode,
  targetId: string,
  newSlotId: string,
  parentDir: SplitDirection,
): LayoutNode {
  if (node.kind === 'leaf') {
    if (node.slotId !== targetId) return node;
    const nextDir: SplitDirection = parentDir === 'horizontal' ? 'vertical' : 'horizontal';
    return {
      kind: 'split',
      direction: nextDir,
      first: node,
      second: makeLeaf(newSlotId),
      ratio: 0.5,
    };
  }

  return {
    ...node,
    first: splitLeafPerpendicular(node.first, targetId, newSlotId, node.direction),
    second: splitLeafPerpendicular(node.second, targetId, newSlotId, node.direction),
  };
}

export function removeLeaf(node: LayoutNode | null, slotId: string): LayoutNode | null {
  if (!node) return null;
  if (node.kind === 'leaf') {
    return node.slotId === slotId ? null : node;
  }

  const nextFirst = removeLeaf(node.first, slotId);
  const nextSecond = removeLeaf(node.second, slotId);

  if (!nextFirst) return nextSecond;
  if (!nextSecond) return nextFirst;

  return {
    ...node,
    first: nextFirst,
    second: nextSecond,
  };
}

function swapLeaves(node: LayoutNode, a: string, b: string): LayoutNode {
  if (node.kind === 'leaf') {
    if (node.slotId === a) return makeLeaf(b);
    if (node.slotId === b) return makeLeaf(a);
    return node;
  }
  return {
    ...node,
    first: swapLeaves(node.first, a, b),
    second: swapLeaves(node.second, a, b),
  };
}

function insertRelativeToLeaf(
  node: LayoutNode,
  targetId: string,
  sourceId: string,
  zone: 'left' | 'right' | 'top' | 'bottom',
): LayoutNode {
  if (node.kind === 'leaf') {
    if (node.slotId !== targetId) return node;
    const direction: SplitDirection = zone === 'left' || zone === 'right' ? 'horizontal' : 'vertical';
    const sourceFirst = zone === 'left' || zone === 'top';
    return {
      kind: 'split',
      direction,
      first: sourceFirst ? makeLeaf(sourceId) : node,
      second: sourceFirst ? node : makeLeaf(sourceId),
      ratio: 0.5,
    };
  }
  return {
    ...node,
    first: insertRelativeToLeaf(node.first, targetId, sourceId, zone),
    second: insertRelativeToLeaf(node.second, targetId, sourceId, zone),
  };
}

export function moveLeafToTarget(
  tree: LayoutNode | null,
  sourceId: string,
  targetId: string | null,
  zone: PanelDropZone,
): LayoutNode | null {
  if (!tree) return null;

  if (zone === 'edge-top' || zone === 'edge-bottom' || zone === 'edge-left' || zone === 'edge-right') {
    if (countLeaves(tree) <= 1) return tree;
    const rest = removeLeaf(tree, sourceId);
    if (!rest) return makeLeaf(sourceId);
    const direction: SplitDirection =
      zone === 'edge-left' || zone === 'edge-right' ? 'horizontal' : 'vertical';
    const sourceFirst = zone === 'edge-left' || zone === 'edge-top';
    const ratio = direction === 'vertical' ? (sourceFirst ? 0.36 : 0.64) : sourceFirst ? 0.38 : 0.62;
    return {
      kind: 'split',
      direction,
      first: sourceFirst ? makeLeaf(sourceId) : rest,
      second: sourceFirst ? rest : makeLeaf(sourceId),
      ratio,
    };
  }

  if (!targetId || sourceId === targetId) return tree;

  if (zone === 'center') {
    return swapLeaves(tree, sourceId, targetId);
  }

  const withoutSource = removeLeaf(tree, sourceId);
  if (!withoutSource) return makeLeaf(sourceId);
  return insertRelativeToLeaf(withoutSource, targetId, sourceId, zone);
}

export function computeLayoutRects(tree: LayoutNode | null): Record<string, LayoutRect> {
  const result: Record<string, LayoutRect> = {};
  if (!tree) return result;

  function walk(node: LayoutNode, left: number, top: number, width: number, height: number) {
    if (node.kind === 'leaf') {
      result[node.slotId] = {
        left,
        top,
        width,
        height,
        borderRight: left + width < 99.9,
        borderBottom: top + height < 99.9,
      };
      return;
    }

    if (node.direction === 'horizontal') {
      const firstW = width * node.ratio;
      walk(node.first, left, top, firstW, height);
      walk(node.second, left + firstW, top, width - firstW, height);
    } else {
      const firstH = height * node.ratio;
      walk(node.first, left, top, width, firstH);
      walk(node.second, left, top + firstH, width, height - firstH);
    }
  }

  walk(tree, 0, 0, 100, 100);
  return result;
}
