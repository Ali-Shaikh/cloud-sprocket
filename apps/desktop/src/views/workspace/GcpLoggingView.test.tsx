// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme";
import { normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import type { GcpLogEntriesResult } from "@/types/backend";
import GcpLoggingView from "./GcpLoggingView";

const first="projects/demo/logs/alpha";
const second="projects/demo/logs/beta";
const workspace=normaliseWorkspaceSnapshot({gcpLogs:[{name:first,shortName:"alpha"},{name:second,shortName:"beta"}],gcpInventory:{logs:{loaded:true}}});
const response=(logName:string,body="private-body"):GcpLogEntriesResult=>({logName,entries:[{timestamp:"2026-12-06T00:00:00Z",severity:"ERROR",resourceType:"global",payloadType:"Text",payload:body,payloadTruncated:false}],fromTime:"from",toTime:"to",limit:100,hasMore:false});
function setup(onRead=vi.fn(async(name:string)=>response(name))){
  const onRefresh=vi.fn();const view=render(<ThemeProvider><GcpLoggingView workspace={workspace} onRefresh={onRefresh} onRead={onRead}/></ThemeProvider>);return{...view,onRead,onRefresh};
}
describe("GcpLoggingView",()=>{
  it("requires explicit reading and uses the selected time and severity controls",async()=>{
    const {onRead}=setup();fireEvent.click(screen.getByText("alpha"));expect(onRead).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Time window"),{target:{value:"24"}});fireEvent.change(screen.getByLabelText("Minimum severity"),{target:{value:"ERROR"}});
    fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));await screen.findByText("private-body");expect(onRead).toHaveBeenCalledExactlyOnceWith(first,24,"ERROR");
    fireEvent.change(screen.getByLabelText("Minimum severity"),{target:{value:"WARNING"}});expect(screen.queryByText("private-body")).not.toBeInTheDocument();
  });
  it("ignores an old selection response and labels result and payload limits",async()=>{
    let finish!:(value:GcpLogEntriesResult)=>void;const load=vi.fn((name:string)=>name===first?new Promise<GcpLogEntriesResult>((resolve)=>{finish=resolve;}):Promise.resolve({...response(name,"new-body"),hasMore:true,entries:[{...response(name).entries[0],payload:"new-body",payloadTruncated:true}]}));
    setup(load);fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));fireEvent.click(screen.getByText("beta"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));await screen.findByText("new-body");
    await act(async()=>{finish(response(first,"old-body"));});expect(screen.queryByText("old-body")).not.toBeInTheDocument();expect(screen.getByText("Payload truncated to 8 KiB.")).toBeInTheDocument();expect(screen.getByRole("status")).toHaveTextContent("More entries matched");
  });
  it("clears pending reads on tab refresh and discards mismatched results",async()=>{
    let finish!:(value:GcpLogEntriesResult)=>void;const load=vi.fn(()=>new Promise<GcpLogEntriesResult>((resolve)=>{finish=resolve;}));const view=setup(load);
    fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await act(async()=>{finish(response(first));});expect(view.onRefresh).toHaveBeenCalledOnce();expect(screen.queryByText("private-body")).not.toBeInTheDocument();
    view.unmount();setup(vi.fn(async()=>response(second)));fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));await screen.findByRole("alert");expect(screen.queryByText("private-body")).not.toBeInTheDocument();
  });
  it("keeps failures distinct from empty reads and allows retry",async()=>{
    const load=vi.fn().mockRejectedValueOnce(new Error("Could not read entries" )).mockResolvedValueOnce({...response(first),entries:[]});setup(load);fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));await screen.findByRole("alert");expect(screen.queryByText("No matching entries")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));await screen.findByText("No matching entries");expect(load).toHaveBeenCalledTimes(2);
  });
  it("does not allow an unmounted read to populate a new view",async()=>{
    let finish!:(value:GcpLogEntriesResult)=>void;const view=setup(vi.fn(()=>new Promise<GcpLogEntriesResult>((resolve)=>{finish=resolve;})));fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Read recent entries"}));view.unmount();setup();await act(async()=>{finish(response(first));});await waitFor(()=>expect(screen.queryByText("private-body")).not.toBeInTheDocument());
  });
});
