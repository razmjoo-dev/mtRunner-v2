# Vulkan for Windows programs (design & foundation)

Tracked under [issue #132](https://github.com/everettjf/PocketNT/issues/132) (*Games and emulators* for PocketNT 0.3).

## Why a separate ICD bridge

PocketNT already runs Direct3D 11 on Android's native Vulkan driver by keeping the guest Windows
library and the host Android Vulkan process separate:

```text
Direct3D:  game -> d3d11.dll -> pntd3d.dll ──memfd ring + arenas──► pntgpu -> Android Vulkan
Vulkan:    game -> vulkan-1.dll -> pntvk.dll ──memfd ring + dma_buf──► pntvk -> Android Vulkan
```

A Windows process cannot link against Android's Bionic `libvulkan.so` directly, so a thin Windows
ICD (`vulkan-1.dll` / `pntvk.dll`) forwards commands over the same `memfd` ring + `SOCK_SEQPACKET`
transport pattern used by `driver/gpu/` and `driver/umd/`.

## What this foundation adds

- `driver/common/vk_protocol.hpp`: shared wire format (`Header`, `Escape`, `Op`, command structs,
  Phase 1 query payloads, `ControlHeader` / `ControlReply`, and validation helpers).
- `driver/vulkan/ring.hpp`: lock-free single-producer / single-consumer ring buffer (`RingView`)
  with wrap-safe unsigned arithmetic, `Op::Pad` wrap handling, and acquire/release ordering.
- `driver/vulkan/handle_table.hpp`: thread-safe generation-keyed `HandleTable<T>`.
- `driver/vulkan/server_dispatch.{hpp,cpp}`: bounds-checked `drain_ring()` dispatcher.
- `driver/vulkan/daemon_loop.{hpp,cpp}`: `serve_control_once()` / `serve_ring_once()` daemon loop.
- `driver/vulkan/icd_client.{hpp,cpp}`: portable `IcdClient` with typed Phase 1 discovery helpers.
- `driver/vulkan/main.cpp`: Android **`pntvk`** daemon executable (supports `pntvk --probe`,
  creates `VkInstance`, enumerates physical devices/properties/queues/memory/features, and serves
  the control socket + command ring).
- `kernel/src/win32k/vulkan.{hpp,cpp}` & `kernel/src/spawn.{hpp,cpp}`: `PNVK` kernel escape
  bridge, `memfd` ring setup, `SOCK_SEQPACKET` RPC forwarding, `SCM_RIGHTS` memory FD mapping, and
  futex `Wake`/`Wait` with daemon-loss detection.

## Phased plan

1. **Phase 1 — Discovery & lifecycle:** wire `pntvk` daemon startup in `kernel/` + `driver/vulkan/`,
   implement `vkEnumerateInstanceVersion`, `vkEnumerateInstanceExtensionProperties`,
   `vkEnumeratePhysicalDevices`, device properties/features/queues/memory queries, and a guest
   `vk_smoke.exe` test in `tests/guest/`.
2. **Phase 2 — Rendering & presentation:** add command buffers, SPIR-V shader modules (native
   pass-through — no DXBC translation needed), pipelines, descriptor sets, and `VK_KHR_win32_surface`
   swapchain presentation into `win32k`.
3. **Phase 3 — Performance & real games:** zero-copy `dma_buf` memory mapping for `vkMapMemory`,
   timeline semaphores, async pipeline caching, and testing against real ARM64/x64 Vulkan games and
   emulators (e.g. PPSSPP Vulkan, BeamNG ARM64).

## Limits

- Games that require a kernel anti-cheat driver cannot run on PocketNT.
- This PR is a **draft foundation** until Phase 1 connects the Windows ICD and daemon end to end
  with a guest test.
