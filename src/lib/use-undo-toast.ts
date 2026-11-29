import { toast } from "sonner";

export function undoToast(
  message: string,
  onUndo: () => void | Promise<void>,
) {
  let undone = false;
  toast(message, {
    duration: 6000,
    action: {
      label: "Undo",
      onClick: () => {
        if (undone) return;
        undone = true;
        void Promise.resolve(onUndo()).catch((err) => {
          toast.error(err instanceof Error ? err.message : "Could not undo.");
        });
      },
    },
  });
}
