# Escáner de red y subredes

## 1. Límite de 1024 IPs por destino

Cada destino guardado (CIDR o rango `inicio-fin`) puede incluir como máximo **1024 direcciones**.  
Es una **medida anti-saturación** (tráfego LAN + CPU del servidor), no un fallo de la base de datos.

- CIDR máximo útil: **`/22`** (~1022 hosts).  
- `/21` y más anchos → rechazados.  
- Rango `10.10.1.0-10.10.10.255` (~2556 IPs) → rechazado.

## 2. Cómo cubrir una LAN grande

Parte en varios destinos y guárdalos todos en **Sistema → Subredes**:

```text
10.10.1.0-10.10.4.255
10.10.5.0-10.10.8.255
10.10.9.0-10.10.10.255
```

O varios `10.10.x.0/22`.

## 3. Dónde se usa

Los rangos quedan como defaults del escáner (**Auditoría Red**). Al lanzar un escaneo, el backend expande el destino con el mismo tope.

## 4. Relacionado

- Config UI: Sistema → Subredes  
- Operación general: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md)  
- Índice: [README.md](README.md)
