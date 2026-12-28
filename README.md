# Net Tools

A toolkit for everyday network tasks. It runs entirely in the browser: nothing you type is sent anywhere. Star the tools you use most, search with `/`, and use it offline after the first visit.

## Tools

| Tool | What it does |
| --- | --- |
| **IPv4 calculator** | Network, broadcast, host range, mask and wildcard, address type, PTR and reverse zone, bit view, and splitting a block into subnets. Handles /31 (RFC 3021) and /32. |
| **IPv6 calculator** | RFC 5952 compression and full expansion, prefix range, address type, nibble PTR and reverse zone, prefix splitting, and EUI-64 (SLAAC) addresses from a MAC. |
| **Format converter** | Dotted, integer, hex and binary forms, IPv4-mapped, 6to4 and NAT64 forms, and the IPv4 address embedded in an IPv6 one. |
| **Address plan** | Your blocks and what is in use, IPv4 and IPv6. Finds the free space, places new subnets in the smallest gap that fits, and opens them in the config generator as VLANs with gateways. |
| **VLSM planner** | Add a segment for each subnet with its name and host count, and see its place in the block right away. Segments are allocated largest first, so every block stays aligned. Lists can be pasted as text. Shows leftover space, can export CSV, and can use /31 for point-to-point links. |
| **Route summarizer** | Collapses prefixes, addresses and `a - b` ranges into the fewest exact CIDR blocks. Also shows the single smallest covering supernet and how many extra addresses it pulls in. |
| **Overlap checker** | Compares list A against list B, or list A against itself, and labels each overlap as identical, contains, inside or partial. Also tells you which entries contain a given address. |
| **Config generator** | VLANs and their gateways, link aggregation, access and trunk ports, and static routes for ExtremeXOS, Cisco IOS, Junos (ELS) or RouterOS v7 from a step-by-step form. Every row is explained and checked, and the last step shows how to apply, check and save the result. |
| **Config compare & check** | Compares two configurations by meaning, so a new order or another way to write a port list is not a difference. Checks EXOS and Cisco configurations for risky and forgotten settings, and shows which ones a change added or solved. Hides passwords in the result. |
| **Base settings** | Name, time, management access, logging, SNMPv3, RADIUS, loop protection and banner for a new EXOS or Cisco switch, with placeholders for passwords. |
| **MLAG pair** | Matching configuration for two EXOS switches that act as one towards servers and access switches. |
| **Traffic rules** | A table of who may talk to whom becomes one access list per VLAN for EXOS or Cisco, with the entries for answers, DHCP and IPv6 neighbor discovery. |
| **ACL & wildcard builder** | ExtremeXOS ACL and routing policy files with the commands to apply them, Cisco standard and extended ACLs, Cisco prefix-lists, Junos prefix-lists and MikroTik address-lists, for IPv4 and IPv6. Includes a mask ↔ wildcard converter and a reference table. |
| **MAC address tool** | Bulk conversion between notations, IEEE OUI vendor lookup from bundled data, multicast and locally-administered flags, and the EUI-64 link-local address. |
| **Cluster sizing** | Hosts needed for a list of virtual machines with one or more hosts down, limited by memory or by vCPUs per core. Reads RVTools and CSV exports without keeping machine names, and warns about machines that span NUMA nodes. |
| **Storage capacity** | Usable space, fill limit, survived failures and rebuild time for RAID, ZFS, Ceph and vSAN. |
| **Virtual network** | Network configuration of a Proxmox, ESXi or Hyper-V host together with the EXOS switch ports it is plugged into. |
| **Hypervisor commands** | Everyday commands for Proxmox VE, ESXi and Hyper-V side by side, and the steps to move a machine from VMware to Proxmox. |
| **License counter** | Core licenses for VMware and Windows Server (Standard, Datacenter or per machine). |
| **Change plan** | Steps, checks and rollback for a maintenance window, with clock times and the latest moment to turn back, as text for a ticket. |
| **Availability calculator** | Expected downtime of a chain of components, some of them redundant, and the part to improve first. |
| **Backup planner** | Backup storage for daily, weekly, monthly and yearly restore points, backup window, restore time and offsite copy. |
| **Power planner** | PoE budget and switches needed, rack load, UPS runtime, heat and cost. |
| **MTU & MSS calculator** | Stack PPPoE, MPLS, GRE, GRETAP, IP-in-IP, VXLAN, Geneve, WireGuard, IPsec ESP (exact padding per cipher, with optional NAT-T) or a custom overhead. Gives the inner MTU, IPv4/IPv6 MSS, ping test commands and MTU and MSS configuration for ExtremeXOS, Cisco, Junos, RouterOS and Linux. |
| **Bandwidth & TCP** | Transfer time and the rate needed to hit a deadline, bandwidth-delay product, window-scale factor, window-limited and loss-limited (Mathis) throughput, and a rate unit converter. |
| **Wi-Fi channel planner** | Channels for 2.4, 5 and 6 GHz at every width, for Europe and the US, with frequencies, overlap, radar (DFS) and indoor rules, and power limits. Enter the channels nearby networks use to see which ones are least disturbed. |
| **Wi-Fi power converter** | dBm ↔ mW, radiated power (EIRP) from transmit power, antenna gain and cable loss, compared with the legal limits, and a signal strength guide. |
| **CSR generator** | Creates an ECDSA or RSA key pair and a PKCS#10 signing request with alternative names for servers or clients. Also gives the matching OpenSSL command, so the key can be created on the server instead. |
| **Certificate decoder** | Names, validity, key, usage, extensions and fingerprints of PEM or DER certificates, chains and signing requests. Checks host name coverage, chain order and the maximum lifetime of public certificates. It does not check signatures or trust. |
| **Connectivity checklist** | Seven bottom-up checks (link, IP address, gateway, internet, DNS, service port, MTU). Each one says what to look for and gives the commands for ExtremeXOS, Windows and Debian. |
| **Troubleshooting commands** | ExtremeXOS, Windows (cmd/PowerShell) and Debian commands, side by side and searchable. Your host, port, gateway and interface names are filled into every command. Commands are marked when they need admin/root, are PowerShell-only, or need an extra Debian package. |
| **Port reference** | Searchable list of well-known ports and IP protocol numbers. |

Tools that produce device configuration use ExtremeXOS (Switch Engine) syntax by default. Other platforms can be selected.

## Privacy

The site sets no cookies and loads nothing from other servers. Most inputs are kept in the URL hash (for example `#/ipv4?q=10.0.0.0/22`), which browsers do not send, so you can bookmark or share a calculation. These tools never put their input there:

- **Certificate tools**: generated private keys exist only in the open page.
- **Config compare & check**: configurations exist only in the open page.
- **Change plan**: the draft is kept in the browser tab until you close it.

Favorites and the values of the troubleshooting pages are kept in local storage. The page *Privacy and stored data* lists them and can delete them.

## Development

Requires Node.js 20.19 or newer.

```sh
npm install
npm run dev        # dev server
npm test           # unit tests (Vitest)
npm run build      # type-check and build static files into dist/
npm run preview    # serve the production build
```

The build is a static site with relative asset paths and hash routing. You can host `dist/` anywhere: GitHub Pages, S3, nginx, or an internal web server.

## Deployment

`.github/workflows/deploy.yml` tests, builds and publishes the site to GitHub Pages on every push to `main`. You can also run it by hand from the Actions tab. One-time setup: in **Settings → Pages**, set **Source** to **GitHub Actions**.

## Layout

```
src/
  lib/          Pure logic, no React, one module per topic (+ tests)
  data/         Port and protocol reference, troubleshooting and hypervisor commands
  tools/        One React component per tool, plus registry.ts (navigation)
  components/   Shared UI pieces, such as the row editor of the builders
  storage.ts    Favorites and other values kept in the browser
  sw.js         Offline use. The build fills in the list of files
```

All address math uses `BigInt`, so IPv4 and IPv6 share the same code. The IEEE OUI registry comes from the [`oui-data`](https://github.com/silverwind/oui-data) package. A small Vite plugin (`vite.config.ts`) compacts it at build time into a lazily loaded chunk (about 570 kB gzipped) that only the MAC tool fetches.

Certificates are read and written by a small DER module (`src/lib/der.ts`), and keys come from the browser's Web Crypto API, which needs HTTPS or localhost. The tests check both against the `openssl` command when it is installed.

To add a tool, write the logic in `src/lib/` with tests, add a component in `src/tools/`, and register it in `src/tools/registry.ts`.
