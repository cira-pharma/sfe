import { ProfileLink } from '../../components/app/ProfileLink'
import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Link2, LogOut, Plus, X } from 'lucide-react'
import { DataTable } from '../../components/app/DataTable'
import { Button } from '../../components/ui/button'
import { StatusPill } from '../../components/ui/misc'
import {
  AssignManagerDialog, HireManagerDialog, ResignManagerDialog, UnassignManagerDialog,
} from '../../components/app/PersonnelActions'
import type { Manager, OrgView } from '../../lib/api/org'

/** A manager, or (m = null) a vacant position that keeps its boxes. */
interface Row { m: Manager | null; position?: string; list: { id: number; name: string }[]; code: string; name: string; status: 'Active' | 'Resigned' | 'Vacant'; boxes: string; count: number }
type Dlg = { k: 'hire'; position?: string } | { k: 'assign'; m?: Manager } | { k: 'resign'; m: Manager } | { k: 'unassign'; box: number } | null

export default function ManagersTab({ org, reload }: { org: OrgView; reload: () => void }) {
  const [dlg, setDlg] = useState<Dlg>(null)
  const rows = useMemo<Row[]>(
    () => [
      ...org.positions.filter((p) => p.managerId === null).map((p): Row => ({
        m: null, position: p.key, list: p.boxes, code: '—', name: p.title, status: 'Vacant', boxes: p.boxes.map((x) => x.name).join(', '), count: p.boxes.length,
      })),
      ...org.managers.map((m): Row => {
        const b = org.boxesOfManager.get(m.id) ?? []
        return { m, list: b, code: m.code ?? '—', name: m.name, status: m.status, boxes: b.map((x) => x.name).join(', ') || '—', count: b.length }
      }),
    ],
    [org],
  )
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      { accessorKey: 'name', header: 'Manager', enableHiding: false, cell: (c) => { const { m, name } = c.row.original; return m ? <ProfileLink type="manager" id={m.id}>{name}</ProfileLink> : <span className="font-medium">{name}</span> } },
      { accessorKey: 'code', header: 'Code' },
      { accessorKey: 'status', header: 'Status', cell: (c) => <StatusPill status={c.row.original.status} /> },
      { accessorKey: 'count', header: '# Boxes' },
      {
        accessorKey: 'boxes',
        header: 'Boxes',
        cell: (c) => {
          const { list: boxes, m } = c.row.original
          if (!boxes.length) return '—'
          return (
            <span className="flex max-w-md flex-wrap gap-1">
              {boxes.map((b) => (
                <span key={b.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                  <ProfileLink type="box" id={b.id}>{b.name}</ProfileLink>
                  {m && <button aria-label={`Unassign ${b.name} from ${m.name}`} className="text-muted-foreground hover:text-danger" onClick={() => setDlg({ k: 'unassign', box: b.id })}>
                    <X className="h-3 w-3" />
                  </button>}
                </span>
              ))}
            </span>
          )
        },
      },
      {
        id: 'actions', header: '', enableSorting: false, enableHiding: false,
        cell: (c) => {
          const { m, position } = c.row.original
          if (!m) return <Button size="sm" onClick={() => setDlg({ k: 'hire', position })}>Hire manager</Button>
          return m.status === 'Active' ? (
            <span className="flex gap-1">
              <Button size="icon-sm" variant="ghost" aria-label={`Assign ${m.name} to boxes`} onClick={() => setDlg({ k: 'assign', m })}><Link2 className="h-4 w-4" /></Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Resign ${m.name}`} onClick={() => setDlg({ k: 'resign', m })}><LogOut className="h-4 w-4" /></Button>
            </span>
          ) : null
        },
      },
    ],
    [],
  )
  const close = () => setDlg(null)
  return (
    <>
      <DataTable
        data={rows}
        columns={columns}
        csvName="managers"
        pageSize={15}
        emptyTitle="No managers yet"
        emptyDescription="Import the workbook from Org & Territories, or hire a manager."
        toolbar={<Button size="sm" variant="primary" onClick={() => setDlg({ k: 'hire' })}><Plus className="h-4 w-4" /> Hire manager</Button>}
      />
      {dlg?.k === 'hire' && <HireManagerDialog org={org} presetPosition={dlg.position} open onOpenChange={close} onDone={reload} />}
      {dlg?.k === 'assign' && <AssignManagerDialog org={org} manager={dlg.m} open onOpenChange={close} onDone={reload} />}
      {dlg?.k === 'resign' && <ResignManagerDialog manager={dlg.m} open onOpenChange={close} onDone={reload} />}
      {dlg?.k === 'unassign' && <UnassignManagerDialog org={org} boxId={dlg.box} open onOpenChange={close} onDone={reload} />}
    </>
  )
}
