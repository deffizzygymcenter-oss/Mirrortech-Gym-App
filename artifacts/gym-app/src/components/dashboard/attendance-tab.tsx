import { useState, useEffect } from "react";
import { useListAttendance, useClearAllAttendance, getListAttendanceQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Trash2, Activity } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";

export default function AttendanceTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListAttendance();
  const clearAttendance = useClearAllAttendance();
  const [liveEvents, setLiveEvents] = useState<any[]>([]);

  useEffect(() => {
    const sse = new EventSource('/api/attendance/stream');
    sse.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data);
        setLiveEvents(prev => [event, ...prev].slice(0, 50));
      } catch (err) {}
    };
    return () => sse.close();
  }, []);

  const handleClear = () => {
    if (confirm("Clear all attendance records? This cannot be undone.")) {
      clearAttendance.mutate(undefined, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListAttendanceQueryKey() });
        }
      });
    }
  };

  const records = data?.records || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">ATTENDANCE LOG</h2>
          <p className="text-muted-foreground font-mono text-sm">Real-time access events</p>
        </div>
        <Button 
          variant="destructive" 
          onClick={handleClear}
          disabled={clearAttendance.isPending || records.length === 0}
          className="font-mono text-xs uppercase"
        >
          <Trash2 className="mr-2 h-4 w-4" /> Purge Log
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-3 border border-border bg-card/50 rounded-md backdrop-blur">
          <Table>
            <TableHeader className="bg-black/40">
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Time</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">ID</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Name</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Device</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Type</TableHead>
                <TableHead className="font-mono text-xs uppercase text-muted-foreground">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-border">
                    <TableCell colSpan={6}><Skeleton className="h-6 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : records.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center font-mono text-muted-foreground">
                    No records found
                  </TableCell>
                </TableRow>
              ) : (
                records.map((record) => (
                  <TableRow key={record.id} className="border-border border-b hover:bg-primary/5">
                    <TableCell className="font-mono text-xs">{new Date(record.timestamp).toLocaleString()}</TableCell>
                    <TableCell className="font-mono">{record.employeeNo}</TableCell>
                    <TableCell className="font-medium text-white">{record.memberName || 'Unknown'}</TableCell>
                    <TableCell className="text-muted-foreground">{record.deviceName || record.deviceId || 'N/A'}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px] uppercase">{(record as unknown as Record<string, unknown>)['credentialType'] as string || 'Card'}</Badge>
                    </TableCell>
                    <TableCell>
                      {record.allowed ? (
                        <Badge variant="outline" className="border-primary text-primary bg-primary/10">ALLOWED</Badge>
                      ) : (
                        <Badge variant="outline" className="border-destructive text-destructive bg-destructive/10">DENIED</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col h-[500px] border border-primary/30 bg-black/60 rounded-md relative overflow-hidden">
          <div className="p-3 border-b border-primary/30 flex items-center gap-2 bg-primary/10">
            <Activity className="h-4 w-4 text-primary animate-pulse" />
            <span className="font-display font-bold text-primary tracking-widest text-sm">LIVE FEED</span>
          </div>
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-3">
              {liveEvents.length === 0 ? (
                <div className="text-center font-mono text-xs text-primary/50 py-10">AWAITING SIGNAL...</div>
              ) : (
                liveEvents.map((evt, i) => (
                  <div key={i} className="text-xs font-mono border-l-2 border-primary pl-2 py-1 animate-in slide-in-from-left-2">
                    <div className="text-primary/70">{new Date().toLocaleTimeString()}</div>
                    <div className="text-white">ID: {evt.employeeNo || 'UNK'}</div>
                    <div className={evt.allowed ? 'text-primary' : 'text-destructive'}>
                      {evt.allowed ? 'ACCESS GRANTED' : 'ACCESS DENIED'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}
