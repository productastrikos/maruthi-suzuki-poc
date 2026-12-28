"""Round trip equipment quantities and check old templates without touching workshop data."""
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.db import Database
from backend.governance import ensure_schema
from backend.masters import Masters, seed_masters
from backend.xlsx import read_xlsx, write_xlsx


def test_equipment_lists():
    with tempfile.TemporaryDirectory() as root:
        db = Database(Path(root) / 'test.db')
        try:
            ensure_schema(db)
            seed_masters(db, time.time())
            master = Masters(db)
            before = master.outlets()
            ensure_schema(db)
            ensure_schema(db)
            assert before == master.outlets()
            assert {'ELEC', 'TWO_TECH'} <= {b['code'] for b in master.bay_types()}
            assert {'MSSSP', 'RURAL'} <= {f['code'] for f in master.formats()}
            assert any(t['task_type'] == 'Part replacement' for t in master.tasks())
            workbook = read_xlsx(master.template_xlsx())
            rows = workbook['machine_types']
            assert rows[0][-2:] == ['per_bay', 'per_load']
            rows[1][7:9] = ['2', '0.5']
            user = {'name': 'Test'}
            def stage():
                return master.stage_upload(user, write_xlsx([(k, v, None) for k, v in workbook.items()]))
            upload = stage()
            assert upload['state'] == 'ready', upload['errors']
            master.publish_upload(user, upload['id'], 'Test quantities')
            code = rows[1][0]
            item = master.type_by_code(code)
            assert (item['per_bay'], item['per_load']) == (2, 0.5)
            assert list(map(float, read_xlsx(master.template_xlsx())['machine_types'][1][7:9])) == [2, 0.5]
            rows[1][7:9] = ['-1', 'NaN']
            assert len(stage()['errors']) == 2
            workbook['machine_types'] = [r[:7] for r in rows]
            upload = stage()
            assert upload['state'] == 'ready', upload['errors']
            master.publish_upload(user, upload['id'], 'Original template')
            item = master.type_by_code(code)
            assert (item['per_bay'], item['per_load']) == (2, 0.5)
        finally:
            db.conn.close()


if __name__ == '__main__':
    test_equipment_lists()
    print('PASS equipment lists')
