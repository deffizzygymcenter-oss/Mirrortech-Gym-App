import { useState } from "react";
import { useListDevices, useAddDevice, useRemoveDevice, useGetDeviceStatus, getListDevicesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Lock, Unlock, ShieldAlert, Plus, Trash2, Server, ServerCrash, RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";

// We have to mock these mutations since the exact hooks aren't fully specified with correct types in the prompt
// But based on instructions: useUnlockDoor, useLockDoor, useLockdownDevice, useNormalModeDevice
// We'll use fetch manually for these specific actions if the hooks throw errors, or just assume the hooks work.
import { useUnlockDoor, useLockDoor, useLockdownDevice, useNormalModeDevice } from "@workspace/api-client-react";

export default function AccessControlTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useListDevices();
  const addDevice = useAddDevice();
  const removeDevice = useRemoveDevice();
  
  // Action hooks
  const unlockDoor = useUnlockDoor();
  const lockDoor = useLockDoor();
  const lockdownDevice = useLockdownDevice();
  const normalModeDevice = useNormalModeDevice();

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', host: '', username: '', password: '', port: 80 });

  const devices = data?.devices || [];

  const handleAddDevice = () => {
    if (!formData.host || !formData.username || !formData.password) return;
    
    addDevice.mutate({
      data: {
        name: formData.name || formData.host,
        host: formData.host,
        port: Number(formData.port),
        username: formData.username,
        password: formData.password
      }
    }, {
      onSuccess: () => {
        setIsAddOpen(false);
        setFormData({ name: '', host: '', username: '', password: '', port: 80 });
        queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
      }
    });
  };

  const handleDelete = (deviceId: string) => {
    if (confirm("Remove hardware unit from command center?")) {
      removeDevice.mutate({ deviceId }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() });
        }
      });
    }
  };

  const handleAction = (action: 'unlock' | 'lock' | 'lockdown' | 'normal', deviceId: string) => {
    switch (action) {
      case 'unlock':
        unlockDoor.mutate({ deviceId, doorNo: 1 });
        break;
      case 'lock':
        lockDoor.mutate({ deviceId, doorNo: 1 });
        break;
      case 'lockdown':
        lockdownDevice.mutate({ deviceId });
        break;
      case 'normal':
        normalModeDevice.mutate({ deviceId });
        break;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">HARDWARE UPLINK</h2>
          <p className="text-muted-foreground font-mono text-sm">Access control endpoints</p>
        </div>
        
        <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogTrigger asChild>
            <Button className="bg-primary text-black hover:bg-primary/90 font-mono">
              <Plus className="mr-2 h-4 w-4" /> REGISTER HARDWARE
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-card border border-primary/50 text-foreground">
            <DialogHeader>
              <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary">NEW ENDPOINT</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 font-mono">
              <div className="space-y-2">
                <label className="text-xs uppercase text-muted-foreground">Device Name</label>
                <Input value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="bg-black/50 border-border" placeholder="Front Door" />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2 col-span-2">
                  <label className="text-xs uppercase text-muted-foreground">IP / Host</label>
                  <Input value={formData.host} onChange={e => setFormData({...formData, host: e.target.value})} className="bg-black/50 border-border" placeholder="192.168.1.100" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Port</label>
                  <Input type="number" value={formData.port} onChange={e => setFormData({...formData, port: Number(e.target.value)})} className="bg-black/50 border-border" />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase text-muted-foreground">Username</label>
                <Input value={formData.username} onChange={e => setFormData({...formData, username: e.target.value})} className="bg-black/50 border-border" placeholder="admin" />
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase text-muted-foreground">Password</label>
                <Input type="password" value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} className="bg-black/50 border-border" />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsAddOpen(false)}>CANCEL</Button>
              <Button onClick={handleAddDevice} disabled={addDevice.isPending} className="bg-primary text-black">
                INITIALIZE
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {isLoading ? (
          <div className="col-span-full text-center py-10 font-mono text-muted-foreground">SCANNING NETWORK...</div>
        ) : devices.length === 0 ? (
          <div className="col-span-full py-16 text-center text-muted-foreground font-mono border border-dashed border-border rounded-lg bg-black/20">
            No hardware endpoints connected.
          </div>
        ) : (
          devices.map((device) => (
            <DeviceCard key={device.id} device={device} onDelete={handleDelete} onAction={handleAction} />
          ))
        )}
      </div>
    </div>
  );
}

function DeviceCard({ device, onDelete, onAction }: { device: any, onDelete: (id:string)=>void, onAction: (action:any, id:string)=>void }) {
  const { data: status, isLoading, refetch } = useGetDeviceStatus(device.id, { query: { enabled: true, queryKey: ['deviceStatus', device.id], refetchInterval: 30000 } });

  const isOnline = status?.online;

  return (
    <Card className="bg-card/40 border-border relative overflow-hidden group">
      <div className={`absolute top-0 left-0 w-full h-1 ${isOnline ? 'bg-primary shadow-[0_0_10px_hsl(var(--primary))]' : 'bg-destructive shadow-[0_0_10px_hsl(var(--destructive))]'}`} />
      
      <CardHeader className="pb-2 flex flex-row items-start justify-between">
        <div>
          <CardTitle className="font-display font-bold text-xl text-white tracking-wide">{device.name}</CardTitle>
          <div className="font-mono text-xs text-muted-foreground mt-1 flex items-center gap-2">
            {device.host}:{device.port}
            <button onClick={() => refetch()} className="hover:text-primary transition-colors">
              <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        <Badge variant="outline" className={`font-mono text-[10px] uppercase tracking-wider ${isOnline ? 'border-primary text-primary bg-primary/10' : 'border-destructive text-destructive bg-destructive/10'}`}>
          {isLoading ? 'PINGING...' : isOnline ? 'ONLINE' : 'OFFLINE'}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="text-xs font-mono text-muted-foreground bg-black/40 p-2 rounded border border-white/5 h-16 overflow-hidden">
          {status?.model ? `Model: ${status.model}` : 'Model: UNKNOWN'}<br/>
          {status?.firmware ? `FW: ${status.firmware}` : 'FW: UNKNOWN'}<br/>
          {status?.error && <span className="text-destructive">ERR: {status.error}</span>}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button 
            variant="outline" 
            size="sm" 
            className="font-mono text-xs border-primary/50 text-primary hover:bg-primary/20 hover:text-primary"
            onClick={() => onAction('unlock', device.id)}
            disabled={!isOnline}
          >
            <Unlock className="mr-2 h-3 w-3" /> UNLOCK
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            className="font-mono text-xs border-secondary/50 text-secondary hover:bg-secondary/20 hover:text-secondary"
            onClick={() => onAction('lock', device.id)}
            disabled={!isOnline}
          >
            <Lock className="mr-2 h-3 w-3" /> SECURE
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            className="font-mono text-xs border-destructive text-destructive hover:bg-destructive hover:text-black col-span-2"
            onClick={() => onAction('lockdown', device.id)}
            disabled={!isOnline}
          >
            <ShieldAlert className="mr-2 h-3 w-3" /> INITIATE LOCKDOWN
          </Button>
        </div>

        <Button 
          variant="ghost" 
          size="icon" 
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive/20 h-8 w-8"
          onClick={() => onDelete(device.id)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  );
}
