import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));

async function readSnapshot(fileName) {
  return JSON.parse(await readFile(resolve(directory, fileName), 'utf8'));
}

function analyze(snapshot) {
  const { nodes: rawNodes, edges: rawEdges } = snapshot;
  const { node_fields: nodeFields, edge_fields: edgeFields } =
    snapshot.snapshot.meta;
  const nodeFieldCount = nodeFields.length;
  const edgeFieldCount = edgeFields.length;
  const nodeTypeIndex = nodeFields.indexOf('type');
  const nodeNameIndex = nodeFields.indexOf('name');
  const nodeSelfSizeIndex = nodeFields.indexOf('self_size');
  const nodeEdgeCountIndex = nodeFields.indexOf('edge_count');
  const edgeTypeIndex = edgeFields.indexOf('type');
  const edgeToNodeIndex = edgeFields.indexOf('to_node');
  const nodeTypes = snapshot.snapshot.meta.node_types[nodeTypeIndex];
  const edgeTypes = snapshot.snapshot.meta.edge_types[edgeTypeIndex];
  const nodeCount = rawNodes.length / nodeFieldCount;
  const edgeCount = rawEdges.length / edgeFieldCount;
  const edgeStarts = new Uint32Array(nodeCount);
  let nextEdge = 0;
  for (let node = 0; node < nodeCount; node += 1) {
    edgeStarts[node] = nextEdge;
    nextEdge += rawNodes[node * nodeFieldCount + nodeEdgeCountIndex];
  }

  const dfsNumber = new Int32Array(nodeCount);
  const parent = new Int32Array(nodeCount + 1);
  const vertex = new Int32Array(nodeCount + 1);
  const nodeStack = [0];
  const edgeStack = [edgeStarts[0]];
  let dfsCount = 1;
  dfsNumber[0] = 1;
  vertex[1] = 0;
  while (nodeStack.length > 0) {
    const node = nodeStack[nodeStack.length - 1];
    const nodeEnd =
      edgeStarts[node] + rawNodes[node * nodeFieldCount + nodeEdgeCountIndex];
    const edge = edgeStack[edgeStack.length - 1];
    if (edge >= nodeEnd) {
      nodeStack.pop();
      edgeStack.pop();
      continue;
    }
    edgeStack[edgeStack.length - 1] = edge + 1;
    const edgeType = edgeTypes[rawEdges[edge * edgeFieldCount + edgeTypeIndex]];
    if (edgeType === 'weak') continue;
    const target =
      rawEdges[edge * edgeFieldCount + edgeToNodeIndex] / nodeFieldCount;
    if (dfsNumber[target] !== 0) continue;
    dfsCount += 1;
    dfsNumber[target] = dfsCount;
    vertex[dfsCount] = target;
    parent[dfsCount] = dfsNumber[node];
    nodeStack.push(target);
    edgeStack.push(edgeStarts[target]);
  }

  const predecessorHead = new Int32Array(dfsCount + 1);
  predecessorHead.fill(-1);
  const predecessorNode = new Int32Array(edgeCount);
  const predecessorNext = new Int32Array(edgeCount);
  let predecessorCount = 0;
  for (let node = 0; node < nodeCount; node += 1) {
    const source = dfsNumber[node];
    if (source === 0) continue;
    const edgeStart = edgeStarts[node];
    const nodeEdges = rawNodes[node * nodeFieldCount + nodeEdgeCountIndex];
    for (let offset = 0; offset < nodeEdges; offset += 1) {
      const edge = edgeStart + offset;
      const edgeType =
        edgeTypes[rawEdges[edge * edgeFieldCount + edgeTypeIndex]];
      if (edgeType === 'weak') continue;
      const targetNode =
        rawEdges[edge * edgeFieldCount + edgeToNodeIndex] / nodeFieldCount;
      const target = dfsNumber[targetNode];
      if (target === 0) continue;
      predecessorNode[predecessorCount] = source;
      predecessorNext[predecessorCount] = predecessorHead[target];
      predecessorHead[target] = predecessorCount;
      predecessorCount += 1;
    }
  }

  const semi = new Int32Array(dfsCount + 1);
  const immediateDominator = new Int32Array(dfsCount + 1);
  const ancestor = new Int32Array(dfsCount + 1);
  const label = new Int32Array(dfsCount + 1);
  const bucketHead = new Int32Array(dfsCount + 1);
  const bucketNext = new Int32Array(dfsCount + 1);
  for (let index = 1; index <= dfsCount; index += 1) {
    semi[index] = index;
    label[index] = index;
    bucketHead[index] = -1;
  }

  function evalNode(start) {
    const path = [];
    let node = start;
    while (ancestor[ancestor[node]] !== 0) {
      path.push(node);
      node = ancestor[node];
    }
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const current = path[index];
      const previous = ancestor[current];
      if (semi[label[previous]] < semi[label[current]]) {
        label[current] = label[previous];
      }
      ancestor[current] = ancestor[previous];
    }
    const parentNode = ancestor[start];
    return parentNode !== 0 && semi[label[parentNode]] < semi[label[start]]
      ? label[parentNode]
      : label[start];
  }

  for (let current = dfsCount; current >= 2; current -= 1) {
    for (
      let predecessor = predecessorHead[current];
      predecessor !== -1;
      predecessor = predecessorNext[predecessor]
    ) {
      const candidate = evalNode(predecessorNode[predecessor]);
      semi[current] = Math.min(semi[current], semi[candidate]);
    }
    bucketNext[current] = bucketHead[semi[current]];
    bucketHead[semi[current]] = current;
    ancestor[current] = parent[current];
    let item = bucketHead[parent[current]];
    bucketHead[parent[current]] = -1;
    while (item !== -1) {
      const next = bucketNext[item];
      const candidate = evalNode(item);
      immediateDominator[item] =
        semi[candidate] < semi[item] ? candidate : parent[current];
      item = next;
    }
  }
  for (let current = 2; current <= dfsCount; current += 1) {
    if (immediateDominator[current] !== semi[current]) {
      immediateDominator[current] =
        immediateDominator[immediateDominator[current]];
    }
  }

  const retainedSize = new Float64Array(dfsCount + 1);
  for (let index = 1; index <= dfsCount; index += 1) {
    retainedSize[index] =
      rawNodes[vertex[index] * nodeFieldCount + nodeSelfSizeIndex];
  }
  for (let index = dfsCount; index >= 2; index -= 1) {
    retainedSize[immediateDominator[index]] += retainedSize[index];
  }

  const top = Array.from({ length: dfsCount - 1 }, (_, offset) => offset + 2)
    .sort((left, right) => retainedSize[right] - retainedSize[left])
    .slice(0, 10)
    .map((index) => {
      const node = vertex[index];
      const offset = node * nodeFieldCount;
      return {
        type: nodeTypes[rawNodes[offset + nodeTypeIndex]],
        name: snapshot.strings[rawNodes[offset + nodeNameIndex]].slice(0, 180),
        id: rawNodes[offset + nodeFields.indexOf('id')],
        selfSizeBytes: rawNodes[offset + nodeSelfSizeIndex],
        retainedSizeBytes: retainedSize[index],
      };
    });
  return {
    nodeCount,
    reachableNodeCount: dfsCount,
    retainedBytes: retainedSize[1],
    top,
  };
}

const files = [
  ['memory-before.heapsnapshot', 'before'],
  ['memory-after.heapsnapshot', 'after'],
];
const analysis = {};
for (const [fileName, key] of files) {
  analysis[key] = analyze(await readSnapshot(fileName));
}
const outputPath = resolve(directory, 'heap-snapshot-analysis.json');
await writeFile(outputPath, `${JSON.stringify(analysis, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(analysis, null, 2));
