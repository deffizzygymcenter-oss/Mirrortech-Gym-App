import { useState } from "react";
import { useListDevices, useGetDeviceCards, useAddCard, useDeleteCard, getGetDeviceCardsQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trash2, Plus, CreditCard } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";

export default function CardsTab() {
  const queryClient = useQueryClient();
  const { data: devicesData } = useListDevices();
  const [selectedDevice, setSelectedDevice] = useState<string>("");
  
  const { data: cardsData, isLoading } = useGetDeviceCards(selectedDevice, { 
    query: { 
      enabled: !!selectedDevice,
      queryKey: getGetDeviceCardsQueryKey(selectedDevice)
    } 
  });

  const addCard = useAddCard({ mutation: { mutationKey: ['addCard'] } });
  const deleteCard = useDeleteCard({ mutation: { mutationKey: ['deleteCard'] } });

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ employeeNo: '', cardNo: '' });

  const devices = devicesData?.devices || [];
  const cards = cardsData?.cards || [];

  const handleAddCard = () => {
    if (!selectedDevice || !formData.employeeNo || !formData.cardNo) return;
    
    addCard.mutate({
      deviceId: selectedDevice,
      data: {
        employeeNo: formData.employeeNo,
        cardNo: formData.cardNo
      }
    }, {
      onSuccess: () => {
        setIsAddOpen(false);
        setFormData({ employeeNo: '', cardNo: '' });
        queryClient.invalidateQueries({ queryKey: getGetDeviceCardsQueryKey(selectedDevice) });
      }
    });
  };

  const handleDelete = (cardNo: string) => {
    if (confirm("Revoke this credential?")) {
      deleteCard.mutate({
        deviceId: selectedDevice,
        cardNo
      }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetDeviceCardsQueryKey(selectedDevice) });
        }
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-white">CREDENTIAL MANAGER</h2>
          <p className="text-muted-foreground font-mono text-sm">Sync RFID & NFC assignments</p>
        </div>
        
        <div className="flex gap-4 items-center w-full sm:w-auto">
          <Select value={selectedDevice} onValueChange={setSelectedDevice}>
            <SelectTrigger className="w-[200px] bg-black/40 border-primary/20 font-mono text-xs focus:ring-primary">
              <SelectValue placeholder="SELECT ENDPOINT..." />
            </SelectTrigger>
            <SelectContent className="bg-card border-primary/50 font-mono text-xs">
              {devices.map(d => (
                <SelectItem key={d.id} value={d.id}>{d.name} ({d.host})</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button disabled={!selectedDevice} className="bg-primary text-black hover:bg-primary/90 font-mono">
                <Plus className="mr-2 h-4 w-4" /> ASSIGN
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border border-primary/50 text-foreground">
              <DialogHeader>
                <DialogTitle className="font-display font-bold text-xl tracking-wider text-primary">ASSIGN CREDENTIAL</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4 font-mono">
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Personnel ID</label>
                  <Input value={formData.employeeNo} onChange={e => setFormData({...formData, employeeNo: e.target.value})} className="bg-black/50 border-border" placeholder="e.g. 1001" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs uppercase text-muted-foreground">Card / Tag Number</label>
                  <Input value={formData.cardNo} onChange={e => setFormData({...formData, cardNo: e.target.value})} className="bg-black/50 border-border" placeholder="e.g. 1234567890" />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsAddOpen(false)}>CANCEL</Button>
                <Button onClick={handleAddCard} disabled={addCard.isPending} className="bg-primary text-black">
                  WRITE TO DEVICE
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="border border-border bg-card/50 rounded-md backdrop-blur">
        <Table>
          <TableHeader className="bg-black/40">
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="w-12 text-center"><CreditCard className="h-4 w-4 inline-block text-muted-foreground" /></TableHead>
              <TableHead className="font-mono text-xs uppercase text-muted-foreground">Personnel ID</TableHead>
              <TableHead className="font-mono text-xs uppercase text-muted-foreground">Credential ID</TableHead>
              <TableHead className="font-mono text-xs uppercase text-muted-foreground">Type</TableHead>
              <TableHead className="text-right"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!selectedDevice ? (
              <TableRow>
                <TableCell colSpan={5} className="h-32 text-center font-mono text-muted-foreground uppercase tracking-widest">
                  Select an endpoint to view credentials
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell colSpan={5} className="h-32 text-center font-mono text-primary animate-pulse tracking-widest">
                  READING DEVICE MEMORY...
                </TableCell>
              </TableRow>
            ) : cards.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-32 text-center font-mono text-muted-foreground">
                  No credentials found on this device
                </TableCell>
              </TableRow>
            ) : (
              cards.map((card) => (
                <TableRow key={card.cardNo} className="border-border border-b hover:bg-primary/5">
                  <TableCell className="text-center text-primary/50"><CreditCard className="h-4 w-4 inline-block" /></TableCell>
                  <TableCell className="font-mono text-white">{card.employeeNo}</TableCell>
                  <TableCell className="font-mono text-primary tracking-widest">{card.cardNo}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{card.cardType || 'Normal'}</TableCell>
                  <TableCell className="text-right">
                    <Button 
                      variant="ghost" 
                      size="sm"
                      className="text-destructive hover:bg-destructive/20 hover:text-destructive h-8"
                      onClick={() => handleDelete(card.cardNo)}
                      disabled={deleteCard.isPending}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
