package main

import (
	"database/sql"
	"encoding/json"
)

// Check references against the final state of a transaction, including simultaneous moves and tombstones.
func validateDirectory(tx *sql.Tx, owner, book string) error {
	var statement, directory string
	var args []any
	if book == "" {
		statement = "SELECT key,manifest,max(rev) FROM versions WHERE owner=? AND json_extract(key,'$[0]')='book' GROUP BY key"
		args = []any{owner}
		directory = keyOf("shelf")
	} else {
		statement = "SELECT key,manifest,max(rev) FROM versions WHERE owner=? AND book=? AND json_extract(key,'$[0]') IN ('chapter','character','idea') GROUP BY key"
		args = []any{owner, book}
		directory = keyOf("order", book)
	}
	rows, err := tx.Query(statement, args...)
	if err != nil {
		return err
	}
	live := map[string]bool{}
	for rows.Next() {
		var key, manifest string
		var rev int64
		if err = rows.Scan(&key, &manifest, &rev); err != nil {
			rows.Close()
			return err
		}
		if manifest != "null" {
			live[key] = true
		}
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	var raw []byte
	err = tx.QueryRow(`SELECT coalesce(group_concat(CAST(b.bytes AS TEXT),'' ORDER BY CAST(j.key AS INTEGER)),'')
    FROM json_each((SELECT manifest FROM versions WHERE owner=? AND key=? ORDER BY rev DESC LIMIT 1)) j
    JOIN blocks b ON b.owner=? AND b.hash=j.value`, owner, directory, owner).Scan(&raw)
	if err != nil {
		return err
	}
	var listed []string
	if len(raw) > 0 {
		if book == "" {
			var ids []string
			if err = json.Unmarshal(raw, &ids); err != nil {
				return err
			}
			for _, id := range ids {
				listed = append(listed, keyOf("book", id))
			}
		} else {
			var order struct{ Chapters, Characters, Ideas []string }
			if err = json.Unmarshal(raw, &order); err != nil {
				return err
			}
			for kind, ids := range map[string][]string{"chapter": order.Chapters, "character": order.Characters, "idea": order.Ideas} {
				for _, id := range ids {
					listed = append(listed, keyOf(kind, book, id))
				}
			}
		}
	}
	if len(listed) != len(live) {
		return invalid("目录与作品条目不一致")
	}
	for _, key := range listed {
		if !live[key] {
			return invalid("目录引用了缺失的条目")
		}
	}
	return nil
}
