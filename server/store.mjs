import { DatabaseSync } from "node:sqlite";

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    const version = this.db.prepare("PRAGMA user_version").get().user_version;
    if (version > 1) throw new Error("数据库版本高于当前服务，禁止降级打开。");
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS datasets(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL, lease INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
      PRAGMA user_version=1;`);
  }
  close() {
    this.db.close();
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  datasets() {
    return this.db
      .prepare("SELECT payload FROM datasets ORDER BY id")
      .all()
      .map((r) => JSON.parse(r.payload));
  }
  dataset(id) {
    const row = this.db
      .prepare("SELECT payload FROM datasets WHERE id=?")
      .get(id);
    if (!row) throw Object.assign(new Error("数据集不存在"), { status: 404 });
    return JSON.parse(row.payload);
  }
  insertDataset(data) {
    this.db
      .prepare("INSERT INTO datasets VALUES(?,?,?)")
      .run(data.id, data.version, JSON.stringify(data));
  }
  saveDataset(data, expected) {
    const result = this.db
      .prepare(
        "UPDATE datasets SET revision=?,payload=? WHERE id=? AND revision=?",
      )
      .run(data.version, JSON.stringify(data), data.id, expected);
    if (!result.changes)
      throw Object.assign(new Error("数据已变化，请刷新后重试。"), {
        status: 409,
      });
    return data;
  }
  tasks() {
    return this.db
      .prepare("SELECT payload FROM tasks ORDER BY rowid DESC")
      .all()
      .map((r) => JSON.parse(r.payload));
  }
  task(id) {
    const row = this.db.prepare("SELECT payload FROM tasks WHERE id=?").get(id);
    if (!row) throw Object.assign(new Error("任务不存在"), { status: 404 });
    return JSON.parse(row.payload);
  }
  byKey(key, request) {
    const row = this.db
      .prepare("SELECT request,payload FROM tasks WHERE key=?")
      .get(key);
    if (!row) return null;
    if (row.request !== request)
      throw Object.assign(new Error("幂等键已用于不同请求"), { status: 409 });
    return JSON.parse(row.payload);
  }
  insertTask(task, key, request) {
    this.db
      .prepare(
        "INSERT INTO tasks(id,key,request,status,payload) VALUES(?,?,?,?,?)",
      )
      .run(task.id, key, request, task.status, JSON.stringify(task));
  }
  saveTask(task, lease = 0) {
    this.db
      .prepare("UPDATE tasks SET status=?,lease=?,payload=? WHERE id=?")
      .run(task.status, lease, JSON.stringify(task), task.id);
  }
}
