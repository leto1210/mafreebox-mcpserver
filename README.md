# freebox-mcp 🏠

Developpé à partir du travail de [@HGHugo](https://github.com/HGHugo) — [FreeboxOS-Ultra-Dashboard](https://github.com/HGHugo/FreeboxOS-Ultra-Dashboard), le tableau de bord web pour piloter votre Freebox depuis un navigateur.

**MCP Server pour piloter votre Freebox via Claude AI**

Connecte Claude à l'API officielle Freebox OS pour piloter votre box directement en langage naturel.

> **Intégration** : ce serveur MCP est conçu pour fonctionner aux côtés de [FreeboxOS-Ultra-Dashboard](https://github.com/HGHugo/FreeboxOS-Ultra-Dashboard) (tableau de bord React/Express) via un profil Docker Compose optionnel (`--profile mcp`). Il peut aussi être utilisé seul avec Claude Desktop.

---

## Ce que vous pouvez faire

Une fois connecté, vous pouvez demander à Claude :

- *"Quels appareils sont connectés sur mon réseau ?"*
- *"Montre-moi les téléchargements en cours et leur progression"*
- *"Ajoute ce lien magnet à la liste des téléchargements"*
- *"Quelle est la température de ma Freebox ?"*
- *"Liste mes appels manqués du jour"*
- *"Ouvre le port 8080 vers mon serveur local 192.168.1.10"*
- *"Démarre la VM Ubuntu"*
- *"Active le Wi-Fi"*
- *"Montre-moi les stats de débit des dernières 24h"*

---

## Prérequis

- **Node.js ≥ 24** (ou Docker)
- **Claude Desktop** (avec support MCP)
- Être sur le **même réseau local** que votre Freebox *(l'API Freebox n'est pas accessible depuis internet)*

---

## Installation

### Option 1 — Node.js (recommandé pour Claude Desktop)

```bash
git clone https://github.com/leto1210/mafreebox-mcpserver.git
cd mafreebox-mcpserver
npm install
npm run build
```

### Option 2 — Docker (image pré-compilée)

```bash
docker pull ghcr.io/leto1210/mafreebox-mcpserver:latest
```

L'image officielle utilise **Node 26 Alpine**.

Ou construire depuis les sources :

```bash
docker build -t freebox-mcp .
```

### Option 3 — Docker Compose (avec FreeboxOS-Ultra-Dashboard)

Si vous utilisez le [tableau de bord FreeboxOS-Ultra-Dashboard](https://github.com/HGHugo/FreeboxOS-Ultra-Dashboard), le serveur MCP est disponible en tant que profil Compose optionnel :

```bash
docker compose --profile mcp up -d
```

Le service utilise l'image `ghcr.io/leto1210/mafreebox-mcpserver:latest` et partage le volume `freebox_mcp_data` pour la persistance du token.

---

## Lancer le serveur MCP

### Node.js

```bash
node dist/index.js
```

Ou avec des variables d'environnement personnalisées :

```bash
FREEBOX_HOST=192.168.1.254 FREEBOX_TOKEN_FILE=/chemin/token.json node dist/index.js
```

### Docker

```bash
# Image pré-compilée (recommandé)
docker run --rm -it \
  -v freebox-data:/app/data \
  -e FREEBOX_HOST=mafreebox.freebox.fr \
  ghcr.io/leto1210/mafreebox-mcpserver:latest

# Ou depuis une image construite localement
docker build -t freebox-mcp .
docker run --rm -it \
  -v freebox-data:/app/data \
  -e FREEBOX_HOST=mafreebox.freebox.fr \
  freebox-mcp
```

### Dépannage — mode verbose

```bash
docker run --rm -i \
  -v freebox-data:/app/data \
  -e FREEBOX_HOST=mafreebox.freebox.fr \
  -e DEBUG=1 \
  freebox-mcp
```

Les logs `[DEBUG]` apparaissent sur `stderr` : config au démarrage, chargement/sauvegarde du token, chaque appel d'outil et chaque requête HTTP vers l'API Freebox.

> **Note** : le serveur communique via **stdio** — il est conçu pour être lancé par Claude Desktop comme processus enfant, pas comme un service en arrière-plan. Lancez-le manuellement uniquement pour tester ou déboguer.

---

## Configuration Claude Desktop

Editez `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) ou `%APPDATA%\Claude\claude_desktop_config.json` (Windows).

### Option 1 — Node.js

```json
{
  "mcpServers": {
    "freebox": {
      "command": "node",
      "args": ["/chemin/absolu/vers/freebox-mcp/dist/index.js"],
      "env": {
        "FREEBOX_HOST": "mafreebox.freebox.fr"
      }
    }
  }
}
```

### Option 2 — Docker (image pré-compilée)

```json
{
  "mcpServers": {
    "freebox": {
      "command": "docker",
      "args": [
        "run", "--rm", "-i",
        "-v", "freebox-data:/app/data",
        "-e", "FREEBOX_HOST=mafreebox.freebox.fr",
        "ghcr.io/leto1210/mafreebox-mcpserver:latest"
      ]
    }
  }
}
```

> **`-i` et non `-it`** : Claude Desktop communique via stdio sans TTY — `-t` provoque une erreur. `--rm` supprime le conteneur à chaque arrêt ; le volume `freebox-data` assure la persistance du token.

Redémarrez Claude Desktop.

---

## Première connexion (à faire une seule fois)

1. Dans Claude Desktop, demandez : **"Connecte-toi à ma Freebox"**
2. Claude appellera `freebox_authorize`
3. **Sur votre Freebox** : un message s'affiche sur l'écran LCD
4. **Appuyez sur `>`** pour autoriser l'application
5. Demandez à Claude : **"Vérifie si l'autorisation est accordée"** avec le `track_id` retourné
6. ✅ C'est fait ! Le token est sauvegardé pour les prochaines sessions.

---

## Variables d'environnement

| Variable             | Défaut                          | Description                                          |
|----------------------|---------------------------------|------------------------------------------------------|
| `FREEBOX_HOST`       | `mafreebox.freebox.fr`          | Hostname ou IP de la Freebox                         |
| `FREEBOX_APP_ID`     | `fr.freebox.mcp`                | Identifiant de l'application                         |
| `FREEBOX_TOKEN_FILE` | `<dist>/../freebox_token.json`  | Chemin absolu du fichier token. En Docker : `/app/data/freebox_token.json` (défini dans l'image) |
| `FREEBOX_REQUEST_TIMEOUT` | `10000`                    | Timeout des requêtes HTTP vers la Freebox, en millisecondes |
| `DEBUG`              | _(désactivé)_                   | Mettre à `1` pour activer les logs détaillés sur stderr (config, appels d'outils, requêtes API) |

---

## Outils MCP disponibles (116 outils)

> **Note**: Les outils VM sont automatiquement masqués si le modèle détecté ne les supporte pas.

### 🔐 Authentification (3 outils)
| Outil | Description |
|-------|-------------|
| `freebox_authorize` | Lance la demande d'autorisation (LCD Freebox) |
| `freebox_check_authorization` | Vérifie si l'autorisation a été accordée |
| `freebox_reset_authorization` | Réinitialise le token local pour relancer un enregistrement propre |

### 🌐 Connexion & Système (5 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_connection` | État de la connexion internet, IP publique, débits |
| `freebox_get_system` | Températures, uptime, firmware, mémoire |
| `freebox_get_capabilities` | Modèle détecté + capacités (VM, Wi‑Fi 6GHz/7, stockage) |
| `freebox_reboot` | Redémarre la Freebox |
| `freebox_get_stats` | Statistiques RRD (débit, températures, DSL) |

### 🖥️ Réseau local (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_lan_hosts` | Liste des appareils connectés |
| `freebox_wake_on_lan` | Réveille un appareil par son adresse MAC |

### 📶 Wi-Fi (18 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_wifi` | Configuration Wi-Fi globale |
| `freebox_toggle_wifi` | Active / désactive le Wi-Fi |
| `freebox_get_wifi_networks` | Liste des réseaux (SSID, bandes, sécurité) |
| `freebox_get_wifi_access_points` | Liste des APs par bande (2.4/5/6 GHz) |
| `freebox_get_wifi_stations` | Clients WiFi connectés avec signal/débit |
| `freebox_get_wifi_guest_networks` | Réseaux invités configurés |
| `freebox_add_wifi_guest_network` | Crée un réseau invité |
| `freebox_update_wifi_guest_network` | Modifie un réseau invité |
| `freebox_delete_wifi_guest_network` | Supprime un réseau invité |
| `freebox_get_wifi_planning` | Calendrier d'activation WiFi |
| `freebox_set_wifi_planning` | Configure le calendrier WiFi |
| `freebox_get_wifi_wps_sessions` | Sessions WPS en cours |
| `freebox_start_wifi_wps` | Démarre une session WPS |
| `freebox_stop_wifi_wps` | Arrête la session WPS |
| `freebox_set_wifi_bss` | Active/désactive un BSS WiFi par bande |
| `freebox_get_wifi_mac_filter` | Règles de filtrage MAC WiFi |
| `freebox_get_wifi_temp_disable` | Statut de désactivation temporaire WiFi |
| `freebox_set_wifi_temp_disable` | Désactive temporairement le WiFi |
| `freebox_get_wifi_mlo_config` | Configuration WiFi 7 MLO (Multi Link Operation) |

### 🔧 DHCP (8 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_dhcp` | Config DHCP + baux actifs |
| `freebox_update_dhcp_config` | Met à jour la configuration DHCP (plage IP, DNS, passerelle) |
| `freebox_get_dhcp_dynamic_leases` | Baux DHCP dynamiques actifs |
| `freebox_get_dhcp_static_leases` | Adresses IP fixes assignées |
| `freebox_add_dhcp_static_lease` | Ajoute une IP fixe (MAC) |
| `freebox_update_dhcp_static_lease` | Modifie une assignation IP |
| `freebox_delete_dhcp_static_lease` | Supprime une IP fixe |

### 🔧 Ports & NAT (4 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_port_forwarding` | Règles de redirection de ports |
| `freebox_add_port_forwarding` | Ajoute une règle NAT |
| `freebox_update_port_forwarding` | Modifie une règle NAT existante |
| `freebox_delete_port_forwarding` | Supprime une règle NAT |

### 👨‍👧 Contrôle parental (4 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_parental` | Configuration contrôle parental |
| `freebox_list_parental_profiles` | Liste des profils parentaux |
| `freebox_get_parental_profile` | Détails d'un profil (horaires, filtres) |
| `freebox_update_parental_profile` | Active/désactive ou configure un profil |

### ⬇️ Téléchargements (12 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_downloads` | Liste et progression des téléchargements |
| `freebox_add_download` | Ajoute une URL ou lien magnet |
| `freebox_pause_download` | Met en pause |
| `freebox_resume_download` | Reprend |
| `freebox_delete_download` | Supprime |
| `freebox_get_download_stats` | Statistiques globales (bytes, nb torrents) |
| `freebox_get_downloads_config` | Configuration des téléchargements |
| `freebox_get_download_trackers` | Trackers d'un torrent (seeders/leechers) |
| `freebox_get_download_peers` | Pairs connectés (IP, pays, débit) |
| `freebox_get_download_files` | Fichiers d'un torrent (taille, progression) |
| `freebox_set_download_file_priority` | Définit la priorité de téléchargement |

### 📞 Téléphonie (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_calls` | Journal d'appels (entrants, sortants, manqués) |
| `freebox_mark_call_read` | Marque un appel manqué comme lu |

### 📇 Contacts (5 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_contacts` | Répertoire téléphonique |
| `freebox_get_contact` | Détails d'un contact |
| `freebox_create_contact` | Crée un contact |
| `freebox_update_contact` | Modifie un contact |
| `freebox_delete_contact` | Supprime un contact |

### 📁 Fichiers (8 outils)
| Outil | Description |
|-------|-------------|
| `freebox_list_files` | Explore les fichiers du disque Freebox |
| `freebox_get_file_info` | Métadonnées d'un fichier (taille, date, type) |
| `freebox_create_directory` | Crée un répertoire |
| `freebox_rename_file` | Renomme un fichier ou dossier |
| `freebox_move_files` | Déplace des fichiers |
| `freebox_copy_files` | Copie des fichiers |
| `freebox_delete_files` | Supprime des fichiers |
| `freebox_hash_file` | Calcule le hash d'un fichier (MD5/SHA1/SHA256) |

### 💻 Machines virtuelles (7 outils, Ultra/Delta uniquement)
| Outil | Description |
|-------|-------------|
| `freebox_get_vms` | Liste des VMs et leur état |
| `freebox_start_vm` | Démarre une VM |
| `freebox_stop_vm` | Arrête une VM |
| `freebox_create_vm` | Crée une VM |
| `freebox_delete_vm` | Supprime une VM |
| `freebox_restart_vm` | Redémarre une VM |
| `freebox_get_vm_distros` | Distributions disponibles |

### 🔌 FTP (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_ftp_config` | Configuration du serveur FTP |
| `freebox_set_ftp_config` | Modifie la configuration FTP |

### 🔀 Switch (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_switch_status` | État des ports physiques (lien, vitesse) |
| `freebox_get_switch_port_stats` | Statistiques de trafic par port |

### 🖥️ LCD (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_lcd_config` | Configuration de l'écran LCD |
| `freebox_set_lcd_config` | Modifie la configuration LCD |

### 🔗 Liens de partage (4 outils)
| Outil | Description |
|-------|-------------|
| `freebox_list_share_links` | Liste des liens de partage |
| `freebox_create_share_link` | Crée un lien de partage |
| `freebox_get_share_link` | Détails d'un lien de partage |
| `freebox_delete_share_link` | Supprime un lien de partage |

### 📡 AirMedia (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_airmedia_config` | Configuration AirMedia (AirPlay) |
| `freebox_get_airmedia_receivers` | Récepteurs AirMedia sur le réseau |

### 🔒 VPN Serveur (6 outils)
| Outil | Description |
|-------|-------------|
| `freebox_list_vpn_servers` | Serveurs VPN (OpenVPN, WireGuard, L2TP) |
| `freebox_get_vpn_server_config` | Configuration détaillée d'un serveur VPN |
| `freebox_start_vpn_server` | Démarre un serveur VPN |
| `freebox_stop_vpn_server` | Arrête un serveur VPN |
| `freebox_list_vpn_server_users` | Utilisateurs autorisés sur un serveur VPN |
| `freebox_get_vpn_connections` | Connexions VPN actives |

### 🔑 VPN Client (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_list_vpn_clients` | Configurations VPN client |
| `freebox_get_vpn_client_status` | Statut de connexion VPN client |

### 🛡️ DMZ & Firewall (4 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_dmz_config` | Configuration DMZ |
| `freebox_set_dmz_config` | Configure ou désactive la DMZ |
| `freebox_list_nat_rules` | Règles NAT/firewall entrantes |
| `freebox_list_upnp_redirections` | Redirections UPnP IGD actives |

### 📺 TV & PVR (6 outils)
| Outil | Description |
|-------|-------------|
| `freebox_list_tv_channels` | Chaînes TV disponibles |
| `freebox_list_tv_bouquets` | Bouquets de chaînes |
| `freebox_get_epg` | Guide des programmes TV |
| `freebox_get_pvr_config` | Configuration de l'enregistreur |
| `freebox_list_pvr_recordings` | Enregistrements programmés |
| `freebox_list_pvr_finished` | Enregistrements terminés |

### 🌐 Connexion & Réseau (4 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_connection_config` | Configuration de la connexion internet |
| `freebox_get_connection_logs` | Logs d'événements connexion |
| `freebox_get_ipv6_config` | Configuration IPv6 |
| `freebox_get_ftth_info` | Infos fibre FTTH (puissance optique, atténuation) |

### 🏠 LAN Config (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_lan_config` | Configuration LAN (IP, mode, nom) |
| `freebox_set_lan_config` | Modifie la configuration LAN |

### 🔔 Notifications (1 outil)
| Outil | Description |
|-------|-------------|
| `freebox_get_notifications` | Notifications système Freebox |

### 💾 Stockage (2 outils)
| Outil | Description |
|-------|-------------|
| `freebox_get_storage` | Disques connectés, espace, état SMART |
| `freebox_get_freeplug` | État des adaptateurs CPL |

---

## Historique des versions

| Version | Fonctionnalités clés | Outils | Tests |
|---------|---------------------|--------|-------|
| v1.5.0 | Phase 9-11: File system, connection/network config, WiFi/VM advanced | 116 | 32/32 ✅ |
| v1.4.0 | Phase 6-8: FTP, Switch, LCD, Share links, VPN, Parental, TV/PVR, Contacts, WPS | 90 | 27/27 ✅ |
| v1.3.0 | Phase 4-5: DHCP static leases, WiFi guest/advanced, Download stats | 49 | 14/14 ✅ |
| v1.2.0 | Phase 2-3: Auth reset, model detection, capability caching | 31 | 9/9 ✅ |
| v1.1.2 | Phase 1: HTTP hardening, JSON safety, session retry | 29 | 5/5 ✅ |

---

## Architecture

```
Claude Desktop
     │
     │ MCP (stdio)
     ▼
freebox-mcp (Node.js)
  ├── src/index.ts             # Serveur MCP + 116 outils
  ├── src/freeboxClient.ts     # Client API Freebox (auth HMAC-SHA1, 90+ endpoints)
  ├── src/freeboxClient.test.ts # 32 tests (auth, session, model, Phases 4-11)
  └── Dockerfile               # Image Docker (Node 26-Alpine)
     │
     │ HTTP (réseau local uniquement)
     ▼
Freebox OS API v8+
(mafreebox.freebox.fr)
```

Le serveur tourne en **stdio** : Claude Desktop l'exécute comme un processus enfant et communique via stdin/stdout selon le protocole MCP.

---

## Compatibilité Freebox

| Modèle | Support | VMs |
|--------|---------|-----|
| Freebox Ultra | ✅ Complet | ✅ |
| Freebox Delta | ✅ Complet | ✅ |
| Freebox Pop | ✅ Complet | ❌ |
| Freebox Mini 4K | ⚠️ Partiel | ❌ |
| Freebox Revolution | ⚠️ Partiel | ❌ |

---

## Sécurité

- Le token d'authentification est stocké dans `freebox_token.json` (à côté du binaire), ou dans le chemin défini par `FREEBOX_TOKEN_FILE`
- L'API Freebox n'est accessible que depuis le réseau local : aucune donnée ne transite par internet
- Le serveur MCP tourne en local sur votre machine

---

## Licence

MIT
