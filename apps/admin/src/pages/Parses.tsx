import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { Parse, ParseType } from "@tvbox-hub/shared";
import { PARSE_TYPES, PARSE_TYPE_LABELS } from "@tvbox-hub/shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";
import { ExternalLink } from "@/components/external-link";

const TYPE_OPTIONS = PARSE_TYPES.map((t) => ({
  value: String(t),
  label: `${t} · ${PARSE_TYPE_LABELS[t]}`,
}));

interface ParseFormState {
  name: string;
  type: string;
  url: string;
}

const EMPTY_FORM: ParseFormState = { name: "", type: "0", url: "" };

/** 解析器管理：加入方案的解析器进入 repo.json 的 parses 输出 */
export default function Parses() {
  const [items, setItems] = useState<Parse[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Parse | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ParseFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Parse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/parses");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: Parse[] };
      setItems(body.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载解析器列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(parse: Parse) {
    setEditing(parse);
    setForm({ name: parse.name, type: String(parse.type), url: parse.url });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError("请输入解析器名称");
      return;
    }
    if (!form.url.trim()) {
      setFormError("请输入解析地址");
      return;
    }
    const url = editing ? `/api/parses/${editing.id}` : "/api/parses";
    const res = await fetch(url, {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name.trim(), type: Number(form.type), url: form.url.trim() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFormError(body.error ?? "保存失败");
      return;
    }
    toast.success(editing ? "解析器已更新" : "解析器已添加");
    setFormOpen(false);
    setEditing(null);
    await load();
  }

  async function handleDelete(parse: Parse) {
    const res = await fetch(`/api/parses/${parse.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("删除失败");
      return;
    }
    toast.success("解析器已删除");
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>解析</CardTitle>
        <Button onClick={openCreate}>
          <Plus />
          添加解析器
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            还没有解析器——点右上角「添加解析器」
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>解析地址</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((parse) => (
                <TableRow key={parse.id}>
                  <TableCell className="font-medium">{parse.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {parse.type} · {PARSE_TYPE_LABELS[parse.type]}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-80 truncate font-mono text-xs text-muted-foreground">
                    <ExternalLink href={parse.url} className="text-muted-foreground" />
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-0.5">
                      <Button variant="link" size="sm" onClick={() => openEdit(parse)}>
                        编辑
                      </Button>
                      <Button variant="link-danger" size="sm" onClick={() => setDeleteTarget(parse)}>
                        删除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {items.length > 0 && <p className="mt-2 text-xs text-subtle">共 {items.length} 个解析器</p>}
      </CardContent>

      {/* 新增 / 编辑弹窗 */}
      <Dialog open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑解析器" : "添加解析器"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-name">名称</Label>
              <Input
                id="parse-name"
                placeholder="如：Json并发"
                maxLength={50}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-type">类型</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger id="parse-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="parse-url">解析地址</Label>
              <Input
                id="parse-url"
                placeholder="http(s) 地址；聚合解析可填 Serial / Demo"
                maxLength={200}
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              {formError && <p className="text-xs text-danger">{formError}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
                取消
              </Button>
              <Button type="submit">确定</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该解析器？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后{deleteTarget ? `「${deleteTarget.name}」` : ""}将从所有方案成员中移除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete(deleteTarget!)}>确定</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
