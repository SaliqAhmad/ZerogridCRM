import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, ImageIcon, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function ImagePicker({
  image,
  onChange,
  creating,
  disabled,
}: {
  image: File | null;
  onChange: (file: File | null) => void;
  creating: boolean;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!image) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  return (
    <>
      {image && (
        <div className="col-span-full flex min-w-0 items-center gap-2 rounded-lg border bg-muted/40 p-2">
          {preview && (
            <img
              src={preview}
              alt="Attachment preview"
              className="size-14 rounded-md object-contain"
            />
          )}
          <span className="min-w-0 flex-1 truncate text-xs">{image.name}</span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Remove image"
            disabled={disabled}
            onClick={() => {
              setError("");
              onChange(null);
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {error && (
        <p className="col-span-full text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      <input
        hidden
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (
            !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
            !file.size ||
            file.size > 10 * 1024 * 1024
          ) {
            setError("Choose a JPG, PNG or WebP image up to 10 MB.");
            return;
          }
          setError("");
          onChange(file);
        }}
      />
      <Button
        type="button"
        size={creating ? "sm" : "icon"}
        variant={creating ? "outline" : "ghost"}
        className="mb-2 min-h-11 min-w-11"
        disabled={disabled}
        title={image ? "Replace image" : "Attach image"}
        aria-label={image ? "Replace image" : "Attach image"}
        onClick={() => input.current?.click()}
      >
        <ImagePlus />
        {creating && (image ? "Replace image" : "Attach image")}
      </Button>
    </>
  );
}

export function SupportImage({ threadId, messageId }: { threadId: string; messageId: number }) {
  const [open, setOpen] = useState(false);
  const image = useQuery({
    queryKey: ["support-image", threadId, messageId],
    enabled: open,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("support_messages")
        .select("image_jpeg")
        .eq("conversation_id", threadId)
        .eq("id", messageId)
        .abortSignal(signal)
        .single();
      if (error || !data?.image_jpeg) throw new Error("Image unavailable");
      return "data:image/jpeg;base64," + data.image_jpeg;
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="my-1 flex min-h-10 items-center gap-2 rounded-md border border-current/30 px-3 text-sm font-medium hover:underline"
        >
          <ImageIcon className="size-4" />
          View image
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl" aria-describedby={undefined}>
        <DialogTitle>Support attachment</DialogTitle>
        {image.isError ? (
          <p role="alert">
            Image unavailable.{" "}
            <Button variant="outline" onClick={() => void image.refetch()}>
              Retry
            </Button>
          </p>
        ) : image.data ? (
          <img
            src={image.data}
            alt="Support attachment"
            className="mx-auto max-h-[75dvh] max-w-full object-contain"
          />
        ) : (
          <p role="status">Loading image…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
