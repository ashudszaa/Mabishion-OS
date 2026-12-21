CREATE TABLE pipeline (
 task_id TEXT NOT NULL REFERENCES task(id),
 step INTEGER NOT NULL,
 action TEXT NOT NULL,
 actor TEXT NOT NULL,
 state TEXT NOT NULL,
 request_key TEXT NOT NULL UNIQUE,
 request_body TEXT NOT NULL,
 correlation TEXT NOT NULL,
 artifact BLOB,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
 PRIMARY KEY(task_id,step)
);
CREATE TRIGGER record_step AFTER INSERT ON pipeline BEGIN
 INSERT INTO audit(actor,action,subject,version,correlation)
 VALUES(NEW.actor,NEW.action,NEW.task_id,NEW.step,NEW.correlation);
 UPDATE task SET status=json_extract(NEW.state,'$.status') WHERE id=NEW.task_id;
END;
CREATE TRIGGER frozen_step BEFORE UPDATE ON pipeline BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER frozen_delete BEFORE DELETE ON pipeline BEGIN SELECT RAISE(ABORT,'immutable'); END;
