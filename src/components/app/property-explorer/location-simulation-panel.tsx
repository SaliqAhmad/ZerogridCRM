import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useField } from "./use-field";
import { moveSimulation } from "./location-simulation";

const directions = [
  ["Northwest", "↖", 315],
  ["North", "↑", 0],
  ["Northeast", "↗", 45],
  ["West", "←", 270],
  ["East", "→", 90],
  ["Southwest", "↙", 225],
  ["South", "↓", 180],
  ["Southeast", "↘", 135],
] as const;

export function LocationSimulation({ field: f }: { field: ReturnType<typeof useField> }) {
  const [latitude, setLatitude] = useState("42.6334");
  const [longitude, setLongitude] = useState("-71.3162");
  const [step, setStep] = useState(10);
  const [error, setError] = useState("");
  function start(lng: number, lat: number) {
    if (!f.simulate([lng, lat])) {
      setError("Choose valid coordinates inside the Massachusetts map area.");
      return;
    }
    setError("");
  }
  return (
    <details className="mt-2 rounded-lg border bg-muted/40 p-2 text-xs">
      <summary className="cursor-pointer py-1 font-medium">
        {f.simulatedPosition ? "Simulation active · Test location" : "Test location"}
      </summary>
      <p className="my-2 text-muted-foreground">
        Simulates this app’s location. Visits and assignments still save real changes.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1">
          Latitude
          <Input
            type="number"
            step="any"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
          />
        </label>
        <label className="min-w-0 flex-1">
          Longitude
          <Input
            type="number"
            step="any"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
          />
        </label>
        <Button
          size="sm"
          type="button"
          onClick={() => {
            if (!latitude.trim() || !longitude.trim())
              return setError("Enter latitude and longitude.");
            start(Number(longitude), Number(latitude));
          }}
        >
          Start here
        </Button>
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={() => {
            const point = f.stops[0]?.point ?? f.points.values().next().value;
            if (point) start(point[0], point[1]);
            else setError("Load households on the map first.");
          }}
        >
          At a loaded home
        </Button>
      </div>
      {f.simulatedPosition && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <div className="grid grid-cols-3 gap-1" aria-label="Move simulated location">
            {directions.map(([name, arrow, bearing], index) => (
              <Button
                key={name}
                type="button"
                size="icon"
                variant="outline"
                style={index === 4 ? { gridColumn: 3 } : undefined}
                aria-label={`Move ${name.toLowerCase()} ${step} meters`}
                title={name}
                onClick={() => {
                  const point = moveSimulation(f.simulatedPosition!, bearing, step);
                  start(point[0], point[1]);
                }}
              >
                {arrow}
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2">
              Step
              <select
                aria-label="Simulation step distance"
                className="rounded-md border bg-card px-2"
                value={step}
                onChange={(e) => setStep(Number(e.target.value))}
              >
                {[5, 10, 25, 50].map((meters) => (
                  <option key={meters} value={meters}>
                    {meters} m
                  </option>
                ))}
              </select>
            </label>
            <p role="status">
              {f.simulatedPosition[1].toFixed(6)}, {f.simulatedPosition[0].toFixed(6)}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                f.stopSimulation();
                setError("");
              }}
            >
              Stop simulation
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}
