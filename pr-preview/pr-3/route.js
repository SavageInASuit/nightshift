import { CONFIG } from 'nightshift/config';

const T = CONFIG.tile;

/** A* over the road centre-line graph, used for phone directions and job distances. */
export class RouteFinder {
    constructor(town) {
        this.town = town;
        this.width = town.width;
        this.height = town.height;
        this.graph = town.graph;
        this.cost = new Float32Array(this.width * this.height);
        this.parent = new Int32Array(this.width * this.height);
        this.stamp = new Uint32Array(this.width * this.height);
        this.generation = 0;
    }

    /** Nearest graph tile to a world position, searched in growing square rings. */
    nearestNode(px, py, maxRadius = 24) {
        const tx = Math.floor(px / T);
        const ty = Math.floor(py / T);
        let best = -1;
        let bestDistance = Infinity;

        for (let radius = 0; radius <= maxRadius; radius++) {
            for (let y = ty - radius; y <= ty + radius; y++) {
                for (let x = tx - radius; x <= tx + radius; x++) {
                    if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== radius) {
                        continue;
                    }

                    if (x < 0 || y < 0 || x >= this.width || y >= this.height || !this.graph[y * this.width + x]) {
                        continue;
                    }

                    const distance = Math.hypot((x + 0.5) * T - px, (y + 0.5) * T - py);

                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = y * this.width + x;
                    }
                }
            }

            // Anything in a further ring is at least `radius` tiles away.
            if (best >= 0 && bestDistance < radius * T) {
                break;
            }
        }

        return best;
    }

    /**
     * Route between two world positions.
     * Returns { points: [{x, y}] in world px, tiles } or null.
     */
    find(from, to) {
        const start = this.nearestNode(from.x, from.y);
        const goal = this.nearestNode(to.x, to.y);

        if (start < 0 || goal < 0) {
            return null;
        }

        const nodes = this.search(start, goal);

        if (!nodes) {
            return null;
        }

        const centre = (node) => ({ x: ((node % this.width) + 0.5) * T, y: (Math.floor(node / this.width) + 0.5) * T });
        const points = [{ x: from.x, y: from.y }];

        nodes.forEach((node, i) => {
            const previous = nodes[i - 1];
            const next = nodes[i + 1];

            // Keep only the corners.
            if (previous === undefined || next === undefined || node - previous !== next - node) {
                points.push(centre(node));
            }
        });

        points.push({ x: to.x, y: to.y });

        return { points, tiles: nodes.length };
    }

    search(start, goal) {
        const { width, graph, cost, parent, stamp } = this;
        const generation = ++this.generation;
        const goalX = goal % width;
        const goalY = Math.floor(goal / width);
        const heap = new MinHeap();

        stamp[start] = generation;
        cost[start] = 0;
        parent[start] = -1;
        heap.push(start, 0);

        while (heap.size) {
            const node = heap.pop();

            if (node === goal) {
                const path = [];

                for (let n = goal; n !== -1; n = parent[n]) {
                    path.push(n);
                }

                return path.reverse();
            }

            const x = node % width;
            const y = Math.floor(node / width);

            for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
                if (nx < 0 || ny < 0 || nx >= width || ny >= this.height) {
                    continue;
                }

                const next = ny * width + nx;

                if (!graph[next]) {
                    continue;
                }

                const turning = parent[node] >= 0 && next - node !== node - parent[node];
                const nextCost = cost[node] + 1 + (turning ? 0.5 : 0);

                if (stamp[next] !== generation || nextCost < cost[next]) {
                    stamp[next] = generation;
                    cost[next] = nextCost;
                    parent[next] = node;
                    heap.push(next, nextCost + Math.abs(nx - goalX) + Math.abs(ny - goalY));
                }
            }
        }

        return null;
    }
}

export function routeLength(points) {
    let length = 0;

    for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }

    return length;
}

class MinHeap {
    constructor() {
        this.items = [];
        this.priorities = [];
    }

    get size() {
        return this.items.length;
    }

    push(item, priority) {
        const { items, priorities } = this;
        let i = items.length;
        items.push(item);
        priorities.push(priority);

        while (i > 0) {
            const up = (i - 1) >> 1;

            if (priorities[up] <= priority) {
                break;
            }

            items[i] = items[up];
            priorities[i] = priorities[up];
            i = up;
        }

        items[i] = item;
        priorities[i] = priority;
    }

    pop() {
        const { items, priorities } = this;
        const top = items[0];
        const lastItem = items.pop();
        const lastPriority = priorities.pop();

        if (items.length) {
            let i = 0;

            while (true) {
                const left = i * 2 + 1;
                const right = left + 1;
                let smallest = i;
                let smallestPriority = lastPriority;

                if (left < items.length && priorities[left] < smallestPriority) {
                    smallest = left;
                    smallestPriority = priorities[left];
                }

                if (right < items.length && priorities[right] < smallestPriority) {
                    smallest = right;
                }

                if (smallest === i) {
                    break;
                }

                items[i] = items[smallest];
                priorities[i] = priorities[smallest];
                i = smallest;
            }

            items[i] = lastItem;
            priorities[i] = lastPriority;
        }

        return top;
    }
}
