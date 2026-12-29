import { useState } from "react";
import { reportSaveError } from "@/lib/saveError";

export interface ContentItem {
  id: string;
}

/** Dialog state for a list whose items are added, edited and deleted. */
export function useContentManager<T extends ContentItem>(
  removeItem: (id: string) => Promise<void>,
) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<T | null>(null);
  const [itemToDelete, setItemToDelete] = useState<T | null>(null);

  const handleAdd = () => {
    setEditingItem(null);
    setIsDialogOpen(true);
  };

  const handleEdit = (item: T) => {
    setEditingItem(item);
    setIsDialogOpen(true);
  };

  const handleDelete = async () => {
    if (itemToDelete) {
      if (await reportSaveError(removeItem(itemToDelete.id)))
        setItemToDelete(null);
    }
  };

  const openDeleteDialog = (item: T) => {
    setItemToDelete(item);
  };

  const closeDeleteDialog = () => {
    setItemToDelete(null);
  };

  return {
    isDialogOpen,
    setIsDialogOpen,
    editingItem,
    itemToDelete,
    handleAdd,
    handleEdit,
    handleDelete,
    openDeleteDialog,
    closeDeleteDialog,
  };
}
