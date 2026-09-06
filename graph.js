/**
 * LoopIn: Connect is a proof of concept for a future verified student-identity
 * network. The graph is rebuilt from verified connections queried from Supabase
 * for each request; it is never a persistent source of truth.
 */

class CampusGraph {
  constructor(students) {
    this.studentsById = new Map(); // Hash map: O(1) lookup by id
    this.adjacencyList = new Map(); // Graph: student id -> direct-neighbour ids

    students.forEach((student) => this.addStudent(student));
  }

  addStudent(student) {
    this.studentsById.set(student.id, student);
    if (!this.adjacencyList.has(student.id)) this.adjacencyList.set(student.id, []);
  }

  addConnection(firstId, secondId) {
    if (!this.studentsById.has(firstId) || !this.studentsById.has(secondId)) return;
    const firstNeighbours = this.adjacencyList.get(firstId);
    const secondNeighbours = this.adjacencyList.get(secondId);
    if (!firstNeighbours.includes(secondId)) firstNeighbours.push(secondId);
    if (!secondNeighbours.includes(firstId)) secondNeighbours.push(firstId);
  }

  getStudent(id) {
    return this.studentsById.get(id);
  }

  // BFS guarantees the fewest introductions in an unweighted social graph.
  shortestPath(startId, targetId) {
    if (!this.studentsById.has(startId) || !this.studentsById.has(targetId)) return null;
    if (startId === targetId) return [startId];

    const queue = [startId];
    let head = 0;
    const visited = new Set([startId]);
    const previous = new Map();

    while (head < queue.length) {
      const current = queue[head++]; // Queue dequeue: O(1)
      for (const neighbour of this.adjacencyList.get(current)) {
        if (visited.has(neighbour)) continue;
        visited.add(neighbour);
        previous.set(neighbour, current);
        if (neighbour === targetId) {
          const path = [targetId];
          let cursor = targetId;
          while (previous.has(cursor)) {
            cursor = previous.get(cursor);
            path.unshift(cursor);
          }
          return path;
        }
        queue.push(neighbour);
      }
    }
    return null;
  }

  // Second BFS pass: useful for showing the network's visible circles.
  connectedComponents() {
    const seen = new Set();
    const groups = [];
    for (const id of this.studentsById.keys()) {
      if (seen.has(id)) continue;
      const group = [];
      const queue = [id];
      let head = 0;
      seen.add(id);
      while (head < queue.length) {
        const current = queue[head++];
        group.push(current);
        for (const neighbour of this.adjacencyList.get(current)) {
          if (!seen.has(neighbour)) {
            seen.add(neighbour);
            queue.push(neighbour);
          }
        }
      }
      groups.push(group);
    }
    return groups;
  }

  serialize() {
    return {
      students: [...this.studentsById.values()],
      links: [...this.adjacencyList.entries()].flatMap(([source, targets]) =>
        targets.filter((target) => source < target).map((target) => ({ source, target }))
      ),
      components: this.connectedComponents()
    };
  }
}

module.exports = { CampusGraph };
