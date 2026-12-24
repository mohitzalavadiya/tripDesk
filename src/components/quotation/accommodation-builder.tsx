"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatCurrency } from "@/lib/costing-engine";
import { getErrorMessage } from "@/lib/utils";
import { TripHotelWithHotel } from "@/lib/api-client";
import {
  BedDouble,
  Calendar,
  Copy,
  Edit2,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";

export interface NightPriceRecord {
  nightNumber: number;
  dateLabel: string;
  isoDate?: string;
  pricingSource: "RATE_SHEET" | "MANUAL";
  roomRate: number;
  awebRate: number;
  cwebRate: number;
  cnbRate: number;
  costPrice: number;
  sellingPrice: number;
}

export interface SpecialHotelInclusion {
  id: string;
  name: string;
  description?: string;
  price: number;
}

export interface AccommodationEntryConfig {
  id?: string;
  hotelId: string;
  hotelName: string;
  hotelLocation?: string;
  hotelCategory?: string;
  roomType: string;
  mealPlan: string;
  paxPerRoom: number;
  rooms: number;
  awebCount: number;
  cwebCount: number;
  cnbCount: number;
  complimentaryChildPolicy?: string;
  nights: NightPriceRecord[];
  inclusions?: SpecialHotelInclusion[];
}

interface HotelOption {
  id: string;
  name: string;
  category?: string | null;
  city?: string | null;
  address?: string | null;
  destinationId?: string | null;
}

interface TripNightOption {
  nightNumber: number;
  dateLabel: string;
  isoDate?: string;
}

interface TripDestinationOption {
  id: string;
  name: string;
}

interface AccommodationBuilderProps {
  tripId: string;
  tripStartDate?: string | Date | null;
  tripEndDate?: string | Date | null;
  tripDestinationId?: string | null;
  tripDestinations?: TripDestinationOption[];
  tripHotels: TripHotelWithHotel[];
  canEdit: boolean;
  canViewMargins: boolean;
  onRefresh: () => Promise<void> | void;
}

const MEAL_PLANS = [
  { value: "EP", label: "EP — European Plan (Room Only)" },
  { value: "CP", label: "CP — Continental Plan (Breakfast)" },
  { value: "BB", label: "BB — Bed & Breakfast" },
  { value: "MAP", label: "MAP — Modified American Plan (Breakfast + Dinner)" },
  { value: "AP", label: "AP — American Plan (All Meals)" },
  { value: "FB", label: "FB — Full Board" },
];

const STAR_CATEGORIES = ["3 Star", "4 Star", "5 Star", "Boutique", "Resort", "Homestay", "Villa"];

function buildTripNights(
  startDate?: string | Date | null,
  endDate?: string | Date | null
): TripNightOption[] {
  const nights: TripNightOption[] = [];
  let count = 3;
  let start: Date | null = null;

  if (startDate) {
    const s = new Date(startDate);
    if (!Number.isNaN(s.getTime())) {
      start = s;
      if (endDate) {
        const e = new Date(endDate);
        if (!Number.isNaN(e.getTime()) && e > s) {
          const diffDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays >= 1 && diffDays <= 30) count = diffDays;
        }
      }
    }
  }

  for (let i = 1; i <= count; i++) {
    if (start) {
      const d = new Date(start);
      d.setDate(d.getDate() + (i - 1));
      const label = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      nights.push({
        nightNumber: i,
        dateLabel: `Night ${i} · ${label}`,
        isoDate: d.toISOString().slice(0, 10),
      });
    } else {
      nights.push({
        nightNumber: i,
        dateLabel: `Night ${i}`,
      });
    }
  }
  return nights;
}

function parseTripHotelConfig(th: TripHotelWithHotel): AccommodationEntryConfig {
  if (th.notes) {
    try {
      const parsed = JSON.parse(th.notes);
      if (parsed && parsed.__type === "ACCOMMODATION_V2" && Array.isArray(parsed.nights)) {
        return { ...parsed, id: th.id };
      }
    } catch {
      // fallback to legacy TripHotel fields
    }
  }
  return {
    id: th.id,
    hotelId: th.hotelId,
    hotelName: th.hotel?.name || "Hotel",
    hotelLocation: th.hotel?.city || th.hotel?.address || "",
    hotelCategory: th.hotel?.category || "",
    roomType: th.roomType || "Standard Room",
    mealPlan: th.mealPlan || "CP",
    paxPerRoom: 2,
    rooms: th.rooms || 1,
    awebCount: 0,
    cwebCount: 0,
    cnbCount: 0,
    nights: [
      {
        nightNumber: 1,
        dateLabel: th.checkIn
          ? `Night 1 · ${new Date(th.checkIn).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
            })}`
          : "Night 1",
        isoDate: th.checkIn ? new Date(th.checkIn).toISOString().slice(0, 10) : undefined,
        pricingSource: "MANUAL",
        roomRate: Number(th.nightlyRate || th.totalAmount || 0),
        awebRate: 0,
        cwebRate: 0,
        cnbRate: 0,
        costPrice: 0,
        sellingPrice: Number(th.totalAmount || th.nightlyRate || 0),
      },
    ],
  };
}

export function computeNightSellingTotal(
  night: NightPriceRecord,
  rooms: number,
  awebCount: number,
  cwebCount: number,
  cnbCount: number
): number {
  return (
    Math.max(0, night.roomRate) * Math.max(1, rooms) +
    Math.max(0, night.awebRate) * Math.max(0, awebCount) +
    Math.max(0, night.cwebRate) * Math.max(0, cwebCount) +
    Math.max(0, night.cnbRate) * Math.max(0, cnbCount)
  );
}

export function AccommodationBuilder({
  tripId,
  tripStartDate,
  tripEndDate,
  tripDestinationId,
  tripDestinations = [],
  tripHotels,
  canEdit,
  canViewMargins,
  onRefresh,
}: AccommodationBuilderProps) {
  const tripNights = React.useMemo(
    () => buildTripNights(tripStartDate, tripEndDate),
    [tripStartDate, tripEndDate]
  );

  const parsedEntries = React.useMemo(
    () =>
      tripHotels.map((th) => ({
        tripHotel: th,
        config: parseTripHotelConfig(th),
      })),
    [tripHotels]
  );

  const assignedNightMap = React.useMemo(() => {
    const map = new Map<number, string>();
    for (const { tripHotel, config } of parsedEntries) {
      for (const n of config.nights) {
        map.set(n.nightNumber, tripHotel.id);
      }
    }
    return map;
  }, [parsedEntries]);

  const totalAccommodationAmount = React.useMemo(
    () =>
      parsedEntries.reduce((sum, { tripHotel, config }) => {
        const incTotal = (config.inclusions || []).reduce((s, inc) => s + Number(inc.price || 0), 0);
        return sum + Number(tripHotel.totalAmount || 0) + incTotal;
      }, 0),
    [parsedEntries]
  );

  // Entry & Pricing Modal State
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingTripHotelId, setEditingTripHotelId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  // Hotel Search, Destination Filter & Quick Add Modal State
  const [selectedDestinationId, setSelectedDestinationId] = React.useState<string>(
    tripDestinationId || tripDestinations[0]?.id || ""
  );
  const [hotelDropdownOpen, setHotelDropdownOpen] = React.useState(false);
  const hotelDropdownRef = React.useRef<HTMLDivElement | null>(null);
  const [hotelSearch, setHotelSearch] = React.useState("");
  const [hotelResults, setHotelResults] = React.useState<HotelOption[]>([]);
  const [hotelPage, setHotelPage] = React.useState(1);
  const [hotelTotalPages, setHotelTotalPages] = React.useState(1);
  const [searchingHotels, setSearchingHotels] = React.useState(false);
  const [quickAddOpen, setQuickAddOpen] = React.useState(false);
  const [quickAddSaving, setQuickAddSaving] = React.useState(false);
  const [newHotelName, setNewHotelName] = React.useState("");
  const [newHotelCategory, setNewHotelCategory] = React.useState("4 Star");
  const [newHotelCity, setNewHotelCity] = React.useState("");
  const [newHotelAddress, setNewHotelAddress] = React.useState("");
  const [newHotelPhone, setNewHotelPhone] = React.useState("");
  const [newHotelWebsite, setNewHotelWebsite] = React.useState("");
  const [newHotelNotes, setNewHotelNotes] = React.useState("");

  // Entry Form State
  const [selectedHotel, setSelectedHotel] = React.useState<HotelOption | null>(null);
  const [roomType, setRoomType] = React.useState("Deluxe Room");
  const [roomTypeTouched, setRoomTypeTouched] = React.useState(false);
  const [customRoomTypeMode, setCustomRoomTypeMode] = React.useState(false);
  const [hotelRoomTypes, setHotelRoomTypes] = React.useState<string[]>([]);
  const [hotelRateCombinations, setHotelRateCombinations] = React.useState<
    Array<{ roomType: string | null; mealPlan: string | null }>
  >([]);
  const [loadingRoomTypes, setLoadingRoomTypes] = React.useState(false);
  const [mealPlan, setMealPlan] = React.useState("CP");
  const [mealPlanTouched, setMealPlanTouched] = React.useState(false);
  const [paxPerRoom, setPaxPerRoom] = React.useState(2);
  const [rooms, setRooms] = React.useState(1);
  const [awebCount, setAwebCount] = React.useState(0);
  const [cwebCount, setCwebCount] = React.useState(0);
  const [cnbCount, setCnbCount] = React.useState(0);
  const [complimentaryChildPolicy, setComplimentaryChildPolicy] = React.useState("");
  const [nights, setNights] = React.useState<NightPriceRecord[]>([]);
  const [inclusions, setInclusions] = React.useState<SpecialHotelInclusion[]>([]);
  const [lookingUpRate, setLookingUpRate] = React.useState(false);
  const [lookupNotice, setLookupNotice] = React.useState<{
    type: "info" | "success" | "error";
    message: string;
  } | null>(null);

  // Delete confirmation
  const [deleteTargetId, setDeleteTargetId] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  // Special Inclusion Dialog
  const [inclusionOpen, setInclusionOpen] = React.useState(false);
  const [inclusionName, setInclusionName] = React.useState("");
  const [inclusionDesc, setInclusionDesc] = React.useState("");
  const [inclusionPrice, setInclusionPrice] = React.useState("");

  const searchHotels = React.useCallback(async (q: string, destId: string, page = 1) => {
    if (!destId) {
      setHotelResults([]);
      setHotelPage(1);
      setHotelTotalPages(1);
      return;
    }
    setSearchingHotels(true);
    try {
      const params = new URLSearchParams({
        limit: "20",
        page: String(page),
        destinationId: destId,
      });
      if (q.trim()) params.set("search", q.trim());
      const res = await fetch(`/api/hotels?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.success) {
        const incoming: HotelOption[] = json.data || [];
        setHotelResults((prev) => {
          if (page === 1) return incoming;
          const seen = new Set(prev.map((h) => h.id));
          return [...prev, ...incoming.filter((h) => !seen.has(h.id))];
        });
        setHotelPage(page);
        setHotelTotalPages(Number(json.meta?.totalPages || 1));
      }
    } catch {
      // ignore transient search errors
    } finally {
      setSearchingHotels(false);
    }
  }, []);

  React.useEffect(() => {
    if (!dialogOpen || !hotelDropdownOpen) return;
    const timer = setTimeout(() => {
      searchHotels(hotelSearch, selectedDestinationId);
    }, 200);
    return () => clearTimeout(timer);
  }, [dialogOpen, hotelDropdownOpen, hotelSearch, selectedDestinationId, searchHotels]);

  React.useEffect(() => {
    if (!hotelDropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (hotelDropdownRef.current && !hotelDropdownRef.current.contains(e.target as Node)) {
        setHotelDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHotelDropdownOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [hotelDropdownOpen]);

  // Load non-financial RateSheet room types & meal plan options for the selected hotel
  React.useEffect(() => {
    if (!dialogOpen || !selectedHotel?.id) {
      setHotelRoomTypes([]);
      setHotelRateCombinations([]);
      setLoadingRoomTypes(false);
      return;
    }

    let cancelled = false;
    async function loadOptions() {
      setLoadingRoomTypes(true);
      try {
        const res = await fetch(
          `/api/rate-sheets/options?inventoryId=${encodeURIComponent(selectedHotel!.id)}`
        );
        if (!res.ok) {
          if (!cancelled) {
            setHotelRoomTypes([]);
            setHotelRateCombinations([]);
          }
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;

        const fetchedRoomTypes: string[] = Array.isArray(json.data?.roomTypes)
          ? json.data.roomTypes
          : [];
        const fetchedCombos: Array<{ roomType: string | null; mealPlan: string | null }> =
          Array.isArray(json.data?.combinations) ? json.data.combinations : [];

        setHotelRoomTypes(fetchedRoomTypes);
        setHotelRateCombinations(fetchedCombos);

        if (!roomTypeTouched) {
          if (fetchedRoomTypes.length > 0) {
            const firstRoom = fetchedRoomTypes[0];
            setRoomType(firstRoom);
            setCustomRoomTypeMode(false);
            if (!mealPlanTouched) {
              const matchingMeals = fetchedCombos
                .filter((c) => c.roomType?.toLowerCase() === firstRoom.toLowerCase() && c.mealPlan)
                .map((c) => c.mealPlan as string);
              if (matchingMeals.length > 0 && !matchingMeals.includes(mealPlan)) {
                setMealPlan(matchingMeals[0]);
              }
            }
          } else {
            setRoomType("Deluxe Room");
            setCustomRoomTypeMode(false);
          }
        } else if (fetchedRoomTypes.length > 0) {
          const trimmedCurrent = roomType.trim().toLowerCase();
          const exactOption = fetchedRoomTypes.find(
            (rt) => rt.trim().toLowerCase() === trimmedCurrent
          );
          if (exactOption) {
            setCustomRoomTypeMode(false);
          } else {
            // Preserve legacy/custom value (e.g. "Deluxe Room") without rewriting it
            setCustomRoomTypeMode(true);
          }
        }
      } catch {
        if (!cancelled) {
          setHotelRoomTypes([]);
          setHotelRateCombinations([]);
        }
      } finally {
        if (!cancelled) setLoadingRoomTypes(false);
      }
    }

    loadOptions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialogOpen, selectedHotel?.id]);

  const openNewEntry = (preselectNightNumbers?: number[], template?: AccommodationEntryConfig) => {
    setEditingTripHotelId(null);
    setLookupNotice(null);
    if (template) {
      setSelectedHotel({
        id: template.hotelId,
        name: template.hotelName,
        category: template.hotelCategory,
        city: template.hotelLocation,
      });
      setRoomType(template.roomType);
      setRoomTypeTouched(true);
      setCustomRoomTypeMode(false);
      setMealPlan(template.mealPlan);
      setMealPlanTouched(true);
      setPaxPerRoom(template.paxPerRoom);
      setRooms(template.rooms);
      setAwebCount(template.awebCount);
      setCwebCount(template.cwebCount);
      setCnbCount(template.cnbCount);
      setComplimentaryChildPolicy(template.complimentaryChildPolicy || "");
      setInclusions(template.inclusions || []);
    } else {
      setSelectedHotel(null);
      setRoomType("Deluxe Room");
      setRoomTypeTouched(false);
      setCustomRoomTypeMode(false);
      setMealPlan("CP");
      setMealPlanTouched(false);
      setPaxPerRoom(2);
      setRooms(1);
      setAwebCount(0);
      setCwebCount(0);
      setCnbCount(0);
      setComplimentaryChildPolicy("");
      setInclusions([]);
    }

    const defaultNights =
      preselectNightNumbers && preselectNightNumbers.length > 0
        ? tripNights.filter((tn) => preselectNightNumbers.includes(tn.nightNumber))
        : tripNights.filter((tn) => !assignedNightMap.has(tn.nightNumber)).slice(0, 1);

    setNights(
      defaultNights.map((tn) => ({
        nightNumber: tn.nightNumber,
        dateLabel: tn.dateLabel,
        isoDate: tn.isoDate,
        pricingSource: "MANUAL",
        roomRate: 0,
        awebRate: 0,
        cwebRate: 0,
        cnbRate: 0,
        costPrice: 0,
        sellingPrice: 0,
      }))
    );
    setDialogOpen(true);
  };

  const openEditEntry = (th: TripHotelWithHotel, config: AccommodationEntryConfig) => {
    setEditingTripHotelId(th.id);
    setLookupNotice(null);
    setSelectedHotel({
      id: config.hotelId,
      name: config.hotelName,
      category: config.hotelCategory,
      city: config.hotelLocation,
    });
    setRoomType(config.roomType);
    setRoomTypeTouched(true);
    setCustomRoomTypeMode(false);
    setMealPlan(config.mealPlan);
    setMealPlanTouched(true);
    setPaxPerRoom(config.paxPerRoom);
    setRooms(config.rooms);
    setAwebCount(config.awebCount);
    setCwebCount(config.cwebCount);
    setCnbCount(config.cnbCount);
    setComplimentaryChildPolicy(config.complimentaryChildPolicy || "");
    setNights(config.nights.map((n) => ({ ...n })));
    setInclusions(config.inclusions || []);
    setDialogOpen(true);
  };

  const toggleNight = (tn: TripNightOption) => {
    const ownerId = assignedNightMap.get(tn.nightNumber);
    if (ownerId && ownerId !== editingTripHotelId) {
      toast.error(`Night ${tn.nightNumber} is already assigned to another accommodation entry.`);
      return;
    }

    setNights((prev) => {
      const exists = prev.some((n) => n.nightNumber === tn.nightNumber);
      if (exists) {
        return prev.filter((n) => n.nightNumber !== tn.nightNumber);
      }
      const last = prev[prev.length - 1];
      const nextRecord: NightPriceRecord = {
        nightNumber: tn.nightNumber,
        dateLabel: tn.dateLabel,
        isoDate: tn.isoDate,
        pricingSource: last?.pricingSource || "MANUAL",
        roomRate: last?.roomRate || 0,
        awebRate: last?.awebRate || 0,
        cwebRate: last?.cwebRate || 0,
        cnbRate: last?.cnbRate || 0,
        costPrice: last?.costPrice || 0,
        sellingPrice: last
          ? computeNightSellingTotal(last, rooms, awebCount, cwebCount, cnbCount)
          : 0,
      };
      return [...prev, nextRecord].sort((a, b) => a.nightNumber - b.nightNumber);
    });
  };

  const updateNightField = (
    nightNumber: number,
    field: keyof NightPriceRecord,
    value: number | "MANUAL" | "RATE_SHEET"
  ) => {
    setNights((prev) =>
      prev.map((n) => {
        if (n.nightNumber !== nightNumber) return n;
        const updated = { ...n, [field]: value };
        if (field === "roomRate" || field === "awebRate" || field === "cwebRate" || field === "cnbRate") {
          updated.pricingSource = "MANUAL";
          updated.sellingPrice = computeNightSellingTotal(updated, rooms, awebCount, cwebCount, cnbCount);
        }
        return updated;
      })
    );
  };

  const handleRateSheetLookup = async () => {
    if (!selectedHotel) {
      toast.error("Please select a hotel first.");
      return;
    }
    if (nights.length === 0) {
      toast.error("Please select at least one night.");
      return;
    }
    const trimmedRoomType = roomType.trim();
    if (!trimmedRoomType) {
      toast.error("Please select or enter a room type before looking up a Rate Sheet.");
      return;
    }
    setLookingUpRate(true);
    setLookupNotice(null);
    try {
      const checkIn = nights[0]?.isoDate || new Date().toISOString().slice(0, 10);
      const params = new URLSearchParams({
        inventoryId: selectedHotel.id,
        date: checkIn,
        roomType: trimmedRoomType,
        mealPlan,
      });
      const res = await fetch(`/api/rate-sheets/lookup?${params.toString()}`);
      if (res.status === 403) {
        const msg = "RateSheet lookup is restricted for your role. Please enter manual prices.";
        setLookupNotice({ type: "info", message: msg });
        toast.info(msg);
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        const msg = json?.error?.message || "Failed to look up RateSheet.";
        setLookupNotice({ type: "error", message: msg });
        toast.error(msg);
        return;
      }
      if (!json.data?.matched) {
        const roomMatchesCatalogue =
          hotelRoomTypes.length === 0 ||
          hotelRoomTypes.some((rt) => rt.trim().toLowerCase() === trimmedRoomType.toLowerCase());
        const availableMealsForRoom = hotelRateCombinations
          .filter(
            (c) =>
              (!c.roomType || c.roomType.trim().toLowerCase() === trimmedRoomType.toLowerCase()) &&
              c.mealPlan
          )
          .map((c) => c.mealPlan as string);

        let noMatchMsg: string;
        if (hotelRoomTypes.length > 0 && !roomMatchesCatalogue) {
          noMatchMsg = `No active Rate Sheet matched room type "${trimmedRoomType}". Available Rate Sheet room types for ${selectedHotel.name}: ${hotelRoomTypes.join(", ")}. Manual pricing is retained.`;
        } else if (
          availableMealsForRoom.length > 0 &&
          !availableMealsForRoom.some((mp) => mp.toUpperCase() === mealPlan.toUpperCase())
        ) {
          noMatchMsg = `No active Rate Sheet found for "${trimmedRoomType}" with meal plan ${mealPlan} on ${checkIn}. Available meal plans for ${trimmedRoomType}: ${availableMealsForRoom.join(", ")}. Manual pricing is retained.`;
        } else {
          noMatchMsg = `No active Rate Sheet rate found for ${selectedHotel.name} (${trimmedRoomType}, ${mealPlan}) covering ${checkIn}. Manual pricing is retained.`;
        }
        setLookupNotice({ type: "info", message: noMatchMsg });
        toast.info(noMatchMsg);
        return;
      }
      const rawRate =
        json.data?.sellingRate ??
        json.data?.rate ??
        json.data?.netRate ??
        json.data?.costPrice;
      if (rawRate === undefined || rawRate === null) {
        const msg =
          "Matching RateSheet found, but net rate pricing is restricted for your role. Enter manual pricing.";
        setLookupNotice({ type: "info", message: msg });
        toast.info(msg);
        return;
      }
      const resolvedRate = Number(rawRate);
      if (!Number.isFinite(resolvedRate) || resolvedRate < 0) {
        const msg =
          "No valid RateSheet rate found for this hotel, room type, meal plan, and date. Manual pricing is retained.";
        setLookupNotice({ type: "info", message: msg });
        toast.info(msg);
        return;
      }
      const cost = Number(json.data.netRate ?? json.data.costPrice ?? resolvedRate);
      const nextExtraAdult =
        typeof json.data.extraAdultRate === "number" && Number.isFinite(json.data.extraAdultRate)
          ? json.data.extraAdultRate
          : undefined;
      const nextExtraChild =
        typeof json.data.extraChildRate === "number" && Number.isFinite(json.data.extraChildRate)
          ? json.data.extraChildRate
          : undefined;
      setNights((prev) =>
        prev.map((n) => {
          const nextNight = {
            ...n,
            pricingSource: "RATE_SHEET" as const,
            roomRate: resolvedRate,
            ...(nextExtraAdult !== undefined ? { awebRate: nextExtraAdult } : {}),
            ...(nextExtraChild !== undefined ? { cwebRate: nextExtraChild } : {}),
            costPrice: cost * Math.max(1, rooms),
          };
          return {
            ...nextNight,
            sellingPrice: computeNightSellingTotal(
              nextNight,
              rooms,
              awebCount,
              cwebCount,
              cnbCount
            ),
          };
        })
      );
      const appliedLabel = json.data?.rateSheetNumber
        ? `Rate Sheet ${json.data.rateSheetNumber} pricing applied.`
        : "RateSheet pricing applied.";
      setLookupNotice({ type: "success", message: appliedLabel });
      toast.success(appliedLabel);
    } catch {
      const msg = "Unable to complete RateSheet lookup right now. Manual pricing is retained.";
      setLookupNotice({ type: "error", message: msg });
      toast.error(msg);
    } finally {
      setLookingUpRate(false);
    }
  };

  const handleQuickAddHotel = async () => {
    if (!newHotelName.trim()) {
      toast.error("Hotel name is required.");
      return;
    }
    setQuickAddSaving(true);
    try {
      const res = await fetch("/api/hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newHotelName.trim(),
          category: newHotelCategory,
          city: newHotelCity.trim() || undefined,
          address: newHotelAddress.trim() || undefined,
          destinationId: selectedDestinationId || tripDestinationId || undefined,
          phone: newHotelPhone.trim() || undefined,
          website: newHotelWebsite.trim() || undefined,
          notes: newHotelNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to create hotel.");
      }
      const created: HotelOption = json.data;
      setSelectedHotel(created);
      setHotelResults((prev) => [created, ...prev]);
      setQuickAddOpen(false);
      setNewHotelName("");
      setNewHotelCity("");
      setNewHotelAddress("");
      setNewHotelPhone("");
      setNewHotelWebsite("");
      setNewHotelNotes("");
      toast.success(`Added "${created.name}" to agency hotel catalogue.`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setQuickAddSaving(false);
    }
  };

  const handleSaveEntry = async () => {
    if (!selectedHotel) {
      toast.error("Please select or add a hotel.");
      return;
    }
    if (nights.length === 0) {
      toast.error("Please select at least one stay night.");
      return;
    }
    if (rooms < 1 || paxPerRoom < 1) {
      toast.error("Rooms and Pax per room must be at least 1.");
      return;
    }

    const totalSelling = nights.reduce(
      (sum, n) => sum + computeNightSellingTotal(n, rooms, awebCount, cwebCount, cnbCount),
      0
    );
    const avgNightlyRate = nights.length > 0 ? totalSelling / nights.length : totalSelling;
    const firstIso = nights[0]?.isoDate || (tripStartDate ? new Date(tripStartDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
    const checkOutDate = new Date(firstIso);
    checkOutDate.setDate(checkOutDate.getDate() + nights.length);

    const configPayload: AccommodationEntryConfig & { __type: "ACCOMMODATION_V2" } = {
      __type: "ACCOMMODATION_V2",
      hotelId: selectedHotel.id,
      hotelName: selectedHotel.name,
      hotelLocation: selectedHotel.city || selectedHotel.address || "",
      hotelCategory: selectedHotel.category || "",
      roomType: roomType.trim() || "Standard Room",
      mealPlan,
      paxPerRoom,
      rooms,
      awebCount,
      cwebCount,
      cnbCount,
      complimentaryChildPolicy: complimentaryChildPolicy.trim() || undefined,
      nights: nights.map((n) => ({
        ...n,
        sellingPrice: computeNightSellingTotal(n, rooms, awebCount, cwebCount, cnbCount),
      })),
      inclusions,
    };

    setSaving(true);
    try {
      const url = editingTripHotelId
        ? `/api/trips/${tripId}/hotels/${editingTripHotelId}`
        : `/api/trips/${tripId}/hotels`;
      const method = editingTripHotelId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hotelId: selectedHotel.id,
          checkIn: new Date(firstIso).toISOString(),
          checkOut: checkOutDate.toISOString(),
          roomType: configPayload.roomType,
          rooms,
          mealPlan,
          nightlyRate: avgNightlyRate,
          totalAmount: totalSelling,
          notes: JSON.stringify(configPayload),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to save accommodation.");
      }
      toast.success(editingTripHotelId ? "Accommodation updated." : "Accommodation added.");
      setDialogOpen(false);
      await onRefresh();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/hotels/${deleteTargetId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to remove accommodation.");
      }
      toast.success("Accommodation entry removed.");
      setDeleteTargetId(null);
      await onRefresh();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleAddInclusion = () => {
    if (!inclusionName.trim()) {
      toast.error("Service title is required.");
      return;
    }
    const price = Number(inclusionPrice || 0);
    if (Number.isNaN(price) || price < 0) {
      toast.error("Enter a valid non-negative price.");
      return;
    }
    setInclusions((prev) => [
      ...prev,
      {
        id: `inc_${Date.now()}`,
        name: inclusionName.trim(),
        description: inclusionDesc.trim() || undefined,
        price,
      },
    ]);
    setInclusionOpen(false);
    setInclusionName("");
    setInclusionDesc("");
    setInclusionPrice("");
  };

  const nextUnassignedNight = tripNights.find((tn) => !assignedNightMap.has(tn.nightNumber));

  return (
    <div className="w-full space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-indigo-600 shrink-0" />
            <h3 className="font-bold text-slate-900 text-sm sm:text-base">
              Accommodation &amp; Night-Wise Hotel Builder
            </h3>
            <Badge variant="outline" className="text-xs">
              {assignedNightMap.size}/{tripNights.length} Nights
            </Badge>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Assign hotels across stay nights, configure occupancy (AWEB/CWEB/CNB), and manage night-wise pricing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
              Accommodation Total
            </div>
            <div className="text-sm font-bold text-slate-900">
              {formatCurrency(totalAccommodationAmount)}
            </div>
          </div>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
              onClick={() =>
                openNewEntry(nextUnassignedNight ? [nextUnassignedNight.nightNumber] : undefined)
              }
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              {nextUnassignedNight
                ? `Next Night (Night ${nextUnassignedNight.nightNumber})`
                : "Add Accommodation"}
            </Button>
          )}
        </div>
      </div>

      {/* Wide Horizontal Two-Column Accommodation Entries */}
      {parsedEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center">
          <BedDouble className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No hotel stays configured yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Click &quot;Next Night&quot; to select stay nights, choose or quick-add a hotel, and set night-wise prices.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {parsedEntries.map(({ tripHotel, config }) => (
            <div
              key={tripHotel.id}
              className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs"
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Section: Stay Nights, Hotel, Room & Occupancy */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {config.nights.map((n) => (
                      <Badge
                        key={n.nightNumber}
                        className="bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs"
                      >
                        {n.dateLabel}
                      </Badge>
                    ))}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-slate-900">{config.hotelName}</h4>
                      {config.hotelCategory && (
                        <Badge variant="secondary" className="text-xs">
                          {config.hotelCategory}
                        </Badge>
                      )}
                    </div>
                    {config.hotelLocation && (
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3.5 h-3.5" />
                        {config.hotelLocation}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <div>
                      <span className="text-slate-400 block">Meal Plan</span>
                      <span className="font-semibold text-slate-800">{config.mealPlan}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Room Type</span>
                      <span className="font-semibold text-slate-800">{config.roomType}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Rooms × Pax</span>
                      <span className="font-semibold text-slate-800">
                        {config.rooms} Room{config.rooms > 1 ? "s" : ""} · {config.paxPerRoom} Pax/rm
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Extra Beds / Child</span>
                      <span className="font-semibold text-slate-800">
                        AWEB {config.awebCount} · CWEB {config.cwebCount} · CNB {config.cnbCount}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Section: Prices Heading & Date-wise Price Rows */}
                <div className="lg:col-span-5 lg:border-l lg:border-slate-100 lg:pl-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Prices
                    </h5>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => openEditEntry(tripHotel, config)}
                      >
                        <Edit2 className="w-3 h-3 mr-1" />
                        Given Price
                      </Button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/40">
                    {config.nights.map((n) => (
                      <div
                        key={n.nightNumber}
                        className="flex items-center justify-between px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-700">{n.dateLabel}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {n.pricingSource === "RATE_SHEET" ? "Rate Sheet" : "Manual"}
                          </Badge>
                        </div>
                        <span className="font-semibold text-slate-900">
                          {formatCurrency(n.sellingPrice)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between px-3 py-2 text-xs bg-indigo-50/50 font-bold text-indigo-950">
                      <span>Entry Subtotal</span>
                      <span>{formatCurrency(Number(tripHotel.totalAmount || 0))}</span>
                    </div>
                  </div>
                  {canViewMargins &&
                    config.nights.some((n) => n.costPrice > 0) && (
                      <div className="text-[11px] text-slate-500 text-right">
                        Internal Cost:{" "}
                        {formatCurrency(
                          config.nights.reduce((s, n) => s + Number(n.costPrice || 0), 0)
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* Bottom Actions */}
              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openNewEntry(
                          nextUnassignedNight ? [nextUnassignedNight.nightNumber] : undefined
                        )
                      }
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Next Night
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        openNewEntry(
                          nextUnassignedNight ? [nextUnassignedNight.nightNumber] : [],
                          config
                        )
                      }
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" />
                      Duplicate
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                    onClick={() => setDeleteTargetId(tripHotel.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                    Remove
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Accommodation & Pricing Modal (Wider 2-col layout) */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-3xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingTripHotelId ? "Edit Accommodation & Given Price" : "Add Accommodation Stay"}
            </DialogTitle>
            <DialogDescription>
              Select stay nights, choose or quick-add a hotel, configure occupancy, and set night-wise prices.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* Stay Nights */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                1. Stay Nights (Multi-Select)
              </label>
              <div className="flex flex-wrap gap-2">
                {tripNights.map((tn) => {
                  const selected = nights.some((n) => n.nightNumber === tn.nightNumber);
                  const assignedElsewhere =
                    assignedNightMap.has(tn.nightNumber) &&
                    assignedNightMap.get(tn.nightNumber) !== editingTripHotelId;
                  return (
                    <button
                      key={tn.nightNumber}
                      type="button"
                      disabled={assignedElsewhere}
                      onClick={() => toggleNight(tn)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        selected
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : assignedElsewhere
                          ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed line-through"
                          : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                      }`}
                    >
                      {tn.dateLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Hotel Search & Quick Add Trigger */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                  2. Hotel Selection
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setQuickAddOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add New Hotel
                </Button>
              </div>

              {tripDestinations.length === 0 ? (
                <div className="rounded-lg border border-dashed border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-800">
                  No trip destinations have been added yet. Please add a destination to this trip in the Destinations tab before assigning accommodation.
                </div>
              ) : tripDestinations.length > 1 ? (
                <div className="mb-2">
                  <label className="text-[11px] text-slate-500 mb-1 block">Trip Destination</label>
                  <Select
                    value={selectedDestinationId}
                    onValueChange={(v) => {
                      if (v) {
                        setSelectedDestinationId(v);
                        setSelectedHotel(null);
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select destination">
                        {tripDestinations.find((d) => d.id === selectedDestinationId)?.name ||
                          "Select destination"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {tripDestinations.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              {selectedHotel ? (
                <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold text-indigo-950">{selectedHotel.name}</span>
                    {selectedHotel.category && (
                      <span className="ml-2 text-indigo-700">({selectedHotel.category})</span>
                    )}
                    {(selectedHotel.city || selectedHotel.address) && (
                      <span className="ml-2 text-slate-600">
                        · {selectedHotel.city || selectedHotel.address}
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 text-xs"
                    onClick={() => {
                      setSelectedHotel(null);
                      setRoomTypeTouched(false);
                      setMealPlanTouched(false);
                      setLookupNotice(null);
                      setHotelDropdownOpen(true);
                    }}
                  >
                    Change
                  </Button>
                </div>
              ) : (
                <div ref={hotelDropdownRef} className="relative">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <Input
                      className="pl-9"
                      placeholder={
                        selectedDestinationId
                          ? "Click to search destination hotels..."
                          : "Select a destination first or Add New Hotel"
                      }
                      value={hotelSearch}
                      onClick={() => setHotelDropdownOpen(true)}
                      onChange={(e) => {
                        setHotelSearch(e.target.value);
                        setHotelDropdownOpen(true);
                      }}
                    />
                  </div>
                  {hotelDropdownOpen && (
                    <div className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
                      {!selectedDestinationId ? (
                        <div className="p-3 text-xs text-slate-500">
                          Please select a trip destination above to view matching hotels.
                        </div>
                      ) : searchingHotels ? (
                        <div className="p-3 text-xs text-slate-500 flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching hotels...
                        </div>
                      ) : hotelResults.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500">
                          No hotels found for this destination. Use &quot;Add New Hotel&quot; above.
                        </div>
                      ) : (
                        <>
                          {hotelResults.map((h) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => {
                                setSelectedHotel(h);
                                setRoomTypeTouched(false);
                                setMealPlanTouched(false);
                                setLookupNotice(null);
                                setHotelDropdownOpen(false);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between text-xs"
                            >
                              <div>
                                <div className="font-medium text-slate-900">{h.name}</div>
                                <div className="text-slate-500">
                                  {[h.city, h.address].filter(Boolean).join(" · ") || "Location not set"}
                                </div>
                              </div>
                              {h.category && (
                                <Badge variant="outline" className="text-[11px] flex items-center gap-1">
                                  <Star className="w-3 h-3 text-amber-500" />
                                  {h.category}
                                </Badge>
                              )}
                            </button>
                          ))}
                          {hotelPage < hotelTotalPages && (
                            <button
                              type="button"
                              disabled={searchingHotels}
                              onClick={() => searchHotels(hotelSearch, selectedDestinationId, hotelPage + 1)}
                              className="w-full py-2 text-center text-xs font-medium text-indigo-600 hover:bg-indigo-50/50"
                            >
                              {searchingHotels ? "Loading..." : "Load more hotels"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Room & Occupancy */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                3. Room &amp; Occupancy
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] text-slate-500 mb-1 block">
                    Room Type {loadingRoomTypes ? "(loading...)" : ""}
                  </label>
                  {hotelRoomTypes.length > 0 ? (
                    <>
                      <Select
                        value={customRoomTypeMode ? "__CUSTOM__" : roomType}
                        onValueChange={(v) => {
                          if (!v) return;
                          setRoomTypeTouched(true);
                          setLookupNotice(null);
                          if (v === "__CUSTOM__") {
                            setCustomRoomTypeMode(true);
                          } else {
                            setCustomRoomTypeMode(false);
                            setRoomType(v);
                          }
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select room type">
                            {customRoomTypeMode
                              ? "Custom / Manual room type"
                              : roomType || "Select room type"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {hotelRoomTypes.map((rt) => (
                            <SelectItem key={rt} value={rt}>
                              {rt}
                            </SelectItem>
                          ))}
                          <SelectItem value="__CUSTOM__">Custom / Manual room type...</SelectItem>
                        </SelectContent>
                      </Select>
                      {customRoomTypeMode && (
                        <div className="space-y-1">
                          <Input
                            value={roomType}
                            onChange={(e) => {
                              setRoomType(e.target.value);
                              setRoomTypeTouched(true);
                              setLookupNotice(null);
                            }}
                            placeholder="Enter custom room type"
                          />
                          {roomType.trim() &&
                            !hotelRoomTypes.some(
                              (rt) => rt.trim().toLowerCase() === roomType.trim().toLowerCase()
                            ) && (
                              <p className="text-[11px] text-amber-700 leading-snug">
                                Preserving &quot;{roomType}&quot;. Rate Sheet catalogue for this hotel:{" "}
                                {hotelRoomTypes.join(", ")}.
                              </p>
                            )}
                        </div>
                      )}
                    </>
                  ) : (
                    <Input
                      value={roomType}
                      onChange={(e) => {
                        setRoomType(e.target.value);
                        setRoomTypeTouched(true);
                        setLookupNotice(null);
                      }}
                      placeholder="e.g. Deluxe, Suite, Deluxe Room"
                    />
                  )}
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">Meal Plan</label>
                  <Select
                    value={mealPlan}
                    onValueChange={(v) => {
                      if (v) {
                        setMealPlan(v);
                        setMealPlanTouched(true);
                        setLookupNotice(null);
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MEAL_PLANS.map((mp) => (
                        <SelectItem key={mp.value} value={mp.value}>
                          {mp.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-500 mb-1 block">Rooms</label>
                    <Input
                      type="number"
                      min={1}
                      value={rooms}
                      onChange={(e) => setRooms(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 mb-1 block">Pax / Room</label>
                    <Input
                      type="number"
                      min={1}
                      value={paxPerRoom}
                      onChange={(e) => setPaxPerRoom(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">
                    AWEB (Adult With Extra Bed)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={awebCount}
                    onChange={(e) => setAwebCount(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">
                    CWEB (Child With Extra Bed)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={cwebCount}
                    onChange={(e) => setCwebCount(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 mb-1 block">
                    CNB (Child Without Extra Bed)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={cnbCount}
                    onChange={(e) => setCnbCount(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
              </div>
            </div>

            {/* Given Price Table (Unit Price, Qty, Calculated Total) */}
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  4. Given Price (Night-Wise)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setInclusionOpen(true)}
                  >
                    <Sparkles className="w-3.5 h-3.5 mr-1" />
                    Add Service
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={lookingUpRate || !selectedHotel || nights.length === 0}
                    onClick={handleRateSheetLookup}
                  >
                    {lookingUpRate && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                    Lookup Rate Sheet
                  </Button>
                </div>
              </div>

              {lookupNotice && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    lookupNotice.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : lookupNotice.type === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : "border-amber-200 bg-amber-50 text-amber-800"
                  }`}
                >
                  {lookupNotice.message}
                </div>
              )}

              {nights.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 rounded-lg border border-dashed">
                  Select at least one night above to configure pricing.
                </div>
              ) : (
                <div className="space-y-3 max-h-[25vh] overflow-y-auto pr-1">
                  {nights.map((n) => {
                    const nightTotal = computeNightSellingTotal(
                      n,
                      rooms,
                      awebCount,
                      cwebCount,
                      cnbCount
                    );
                    return (
                      <div
                        key={n.nightNumber}
                        className="rounded-lg border border-slate-200 p-3 space-y-2.5 bg-slate-50/40"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {n.dateLabel}
                            </span>
                            <Badge variant="outline" className="text-[10px]">
                              {n.pricingSource === "RATE_SHEET" ? "Rate Sheet" : "Manual"}
                            </Badge>
                          </div>
                          <span className="text-xs font-bold text-indigo-700">
                            Night Total: {formatCurrency(nightTotal)}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="flex items-center justify-between gap-2 bg-white p-2 rounded border border-slate-100">
                            <span className="text-slate-600 font-medium">Room (2P) × {rooms}</span>
                            <Input
                              type="number"
                              min={0}
                              className="w-20 sm:w-28 h-8 text-right"
                              value={n.roomRate}
                              onChange={(e) =>
                                updateNightField(
                                  n.nightNumber,
                                  "roomRate",
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                            />
                            <span className="w-16 sm:w-20 text-right font-semibold shrink-0">
                              {formatCurrency(n.roomRate * rooms)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white p-2 rounded border border-slate-100">
                            <span className="text-slate-600 font-medium">AWEB × {awebCount}</span>
                            <Input
                              type="number"
                              min={0}
                              className="w-20 sm:w-28 h-8 text-right"
                              value={n.awebRate}
                              onChange={(e) =>
                                updateNightField(
                                  n.nightNumber,
                                  "awebRate",
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                            />
                            <span className="w-16 sm:w-20 text-right font-semibold shrink-0">
                              {formatCurrency(n.awebRate * awebCount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white p-2 rounded border border-slate-100">
                            <span className="text-slate-600 font-medium">CWEB × {cwebCount}</span>
                            <Input
                              type="number"
                              min={0}
                              className="w-20 sm:w-28 h-8 text-right"
                              value={n.cwebRate}
                              onChange={(e) =>
                                updateNightField(
                                  n.nightNumber,
                                  "cwebRate",
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                            />
                            <span className="w-16 sm:w-20 text-right font-semibold shrink-0">
                              {formatCurrency(n.cwebRate * cwebCount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white p-2 rounded border border-slate-100">
                            <span className="text-slate-600 font-medium">CNB × {cnbCount}</span>
                            <Input
                              type="number"
                              min={0}
                              className="w-20 sm:w-28 h-8 text-right"
                              value={n.cnbRate}
                              onChange={(e) =>
                                updateNightField(
                                  n.nightNumber,
                                  "cnbRate",
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                            />
                            <span className="w-16 sm:w-20 text-right font-semibold shrink-0">
                              {formatCurrency(n.cnbRate * cnbCount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {inclusions.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">
                    Special Hotel Services
                  </div>
                  {inclusions.map((inc) => (
                    <div
                      key={inc.id}
                      className="flex items-center justify-between rounded border border-slate-200 px-3 py-1.5 text-xs bg-white"
                    >
                      <span>{inc.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{formatCurrency(inc.price)}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          onClick={() =>
                            setInclusions((prev) => prev.filter((x) => x.id !== inc.id))
                          }
                        >
                          <Trash2 className="w-3 h-3 text-rose-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={saving} onClick={handleSaveEntry}>
              {saving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              {editingTripHotelId ? "Save Changes" : "Save Accommodation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Wide Quick Add Hotel Modal (850-1000px desktop) */}
      <Dialog open={quickAddOpen} onOpenChange={setQuickAddOpen}>
        <DialogContent className="sm:max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add New Hotel to Agency Catalogue</DialogTitle>
            <DialogDescription>
              Quickly add a hotel and immediately select it for this trip. No rate sheet is required.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">Hotel Name *</label>
              <Input
                placeholder="e.g. Taj Lake Palace"
                value={newHotelName}
                onChange={(e) => setNewHotelName(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">Star Rating</label>
              <Select value={newHotelCategory} onValueChange={(v) => v && setNewHotelCategory(v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Star Rating" />
                </SelectTrigger>
                <SelectContent>
                  {STAR_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">City / Destination</label>
              <Input
                placeholder="e.g. Udaipur"
                value={newHotelCity}
                onChange={(e) => setNewHotelCity(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">Location / Address</label>
              <Input
                placeholder="Street, area, or landmark"
                value={newHotelAddress}
                onChange={(e) => setNewHotelAddress(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">Contact Phone</label>
              <Input
                placeholder="Optional phone"
                value={newHotelPhone}
                onChange={(e) => setNewHotelPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">Website</label>
              <Input
                placeholder="Optional website URL"
                value={newHotelWebsite}
                onChange={(e) => setNewHotelWebsite(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-700 mb-1 block">
                Amenities, Check-in/out &amp; Child Policy Notes
              </label>
              <Textarea
                placeholder="Optional room categories, meal plans, check-in/out times, or child age policy"
                rows={3}
                value={newHotelNotes}
                onChange={(e) => setNewHotelNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setQuickAddOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={quickAddSaving} onClick={handleQuickAddHotel}>
              {quickAddSaving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Save &amp; Select Hotel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Special Hotel Service Modal */}
      <Dialog open={inclusionOpen} onOpenChange={setInclusionOpen}>
        <DialogContent className="sm:max-w-md w-[95vw]">
          <DialogHeader>
            <DialogTitle>Add Special Hotel Service</DialogTitle>
            <DialogDescription>
              Add honeymoon cake, candlelight dinner, room decoration, or celebration arrangements.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              placeholder="Service title (e.g. Candlelight Dinner)"
              value={inclusionName}
              onChange={(e) => setInclusionName(e.target.value)}
            />
            <Textarea
              placeholder="Description (optional)"
              rows={2}
              value={inclusionDesc}
              onChange={(e) => setInclusionDesc(e.target.value)}
            />
            <Input
              type="number"
              min={0}
              placeholder="Customer Price (₹)"
              value={inclusionPrice}
              onChange={(e) => setInclusionPrice(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setInclusionOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleAddInclusion}>
              Add Service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Remove Accommodation Entry"
        description="Remove this accommodation entry from the trip? The hotel will remain in your agency catalogue."
        confirmText="Remove"
        onConfirm={handleDeleteEntry}
        loading={deleting}
      />
    </div>
  );
}
