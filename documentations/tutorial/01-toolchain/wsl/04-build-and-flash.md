---
title: 编译与烧录：在 WSL 上把固件写进 Blue Pill
description: 在 WSL 里把模板工程配置并编译出固件，看懂源码到芯片链路上每一步在干什么，再把 ST-Link 从 Windows 透传进 WSL、放开 USB 权限，把固件烧进 Blue Pill 的 Flash，最后按常见报错逐个排查烧录失败。
chapter: 1
order: 4
tags:
  - toolchain
  - wsl
difficulty: beginner
---

# 编译与烧录：在 WSL 上把固件写进 Blue Pill

上一页咱们把 `main.c` 指着读了一遍，咱们只指了路，还没有真的动手。这一页笔者带您把模板真编出固件来，咱们一起把它烧进 Blue Pill，再看 PC13 的板载灯按上一页数过的节奏闪。您走完这一页，就能看到自己写的代码真在硬件上跑，整条 WSL 线也就通到了板子上。

WSL 路上的步骤跟 Windows 路线大体一样，咱们路上会碰到两处差别。一处是 Linux 下的 `cmake` 不用带 `-G` 参数，另一处是烧录前的 USB 权限。WSL 看不见 Windows 那边的 USB，您得把 ST-Link（ST 出的调试烧录器）透传进 WSL，再放开设备的权限才能用。两处咱们都会在路上各碰一次，您到时对得上就行。

## 从源码到芯片，中间发生了什么

咱们动手之前，笔者把整趟链路摆出来给您看，后面每一步咱们都在链上走：

```
.c/.s 源文件 → 预处理 → 编译 → 汇编 → .o 目标文件 → 链接 → .elf → objcopy → .bin → 烧进 Flash
```

```mermaid
flowchart LR
    A[".c / .s 源文件"] --> B["预处理"]
    B --> C["编译"]
    C --> D["汇编"]
    D --> E[".o 目标文件"]
    E --> F["链接"]
    F --> G[".elf"]
    G --> H["objcopy"]
    H --> I[".bin"]
    I --> J["烧进 Flash"]
```

链上的每个词，笔者都给您配一句白话。预处理把 `#include` 的头文件和宏展开，咱们不用管它，工具自己就做了。编译和汇编这两步干的活是接着把代码翻成机器码，产出的 `.o` 目标文件就差地址还没填。链接器按链接脚本把所有 `.o` 摆进芯片的内存里、填好地址，产出的 `.elf` 是带符号和段信息的完整固件文件。最后 `objcopy` 把 `.elf` 里芯片用不着的信息剥掉，剩下的 `.bin` 是纯二进制，烧写工具吃的就它。

链接脚本就是模板里的 `firmware/STM32F103C8TX_FLASH.ld`，工程骨架那一页（上一页的前一页）介绍过它，它管的是代码和数据在芯片两块内存里各住哪儿，咱们真要动它之前，值得去读一读[工程骨架导览](./02-project-structure)或[链接脚本那一页](../../00-foundations/05-golden-template/03-linker-script)的内容。链路的完整走法，主线在[编译链路](../../00-foundations/05-golden-template/06-build-chain)那页带着真实的数字逐段验过，咱们这一页管的是在 WSL 里把链路跑起来。

`CMakeLists.txt` 里还有一条 `POST_BUILD` 的 `add_custom_command`，链接完成了之后，它就自动跑 `objcopy` 生成 `.bin`、再顺手打印一眼内存的占用情况。所以您敲一条 `make`，链路就从源文件一路走到了 `.bin`，中间不用您再补命令。

## 编译：配置一次，然后 make

咱们进模板目录，建一个名字叫 `build/` 的子目录，配置和编译的活都在里面干。下面的命令和输出笔者都在 WSL 里真跑过，您照着敲就行：

```bash
cd /path/to/ST-Forge/project/0_template
mkdir -p build && cd build
cmake ..
make
```

这里就是 WSL 和 Windows 的第一处差别。Windows 上您必须带 `-G "MinGW Makefiles"`，因为 CMake 在 Windows 上默认挑 Visual Studio 当生成器（生成器就是 CMake 选的施工队，它决定用什么方式组织编译）。Linux 上 CMake 默认接的就是 Unix Makefiles，您直接 `cmake ..` 就能接上 `make`，不用您挑。

`cmake ..` 这一步干的活叫配置，它检测编译器、读 `CMakeLists.txt`、生成 `Makefile`（一份写着编译步骤的清单，`make` 照着它的内容干活）。您看到配置输出末尾有 `-- Generating done`，就知道配置过了。然后 `make` 才真正开始编译的活，它一路打印每个文件的编译、链接 `.elf`、生成 `.bin`，咱们结尾会看到这样几行：

```output
[ 94%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text    data     bss     dec     hex filename
   ...      ...     ...     ...     ... STM32F1.elf
[100%] Built target STM32F1.elf
```

中间那行 `text data bss dec hex` 是 `arm-none-eabi-size` 给咱们打的内存占用表，`text` 是进 Flash 的代码和常量，`data` 和 `bss` 是进 RAM 的数据，各项的含义主线在[编译链路](../../00-foundations/05-golden-template/06-build-chain)那页对着段表讲过，咱们这儿就不重复了。您看到 `[100%] Built target`，固件就成了，`.elf` 和 `.bin` 都躺在 `build/` 里等您。

以后您改了源码，不删掉重来也是可以的，咱们再敲一遍 `make` 就行，CMake 会做增量的编译，只重编您动过的文件。您真要从头重来，把 `build/` 删掉重新配置一遍就好了。

## 烧录前，把 ST-Link 的 USB 权限放开

编译出了 `.bin`，接下来咱们靠 OpenOCD 把固件写进芯片。OpenOCD 是开源的烧录调试软件，它通过 ST-Link 替咱们干活。写之前咱们还有一个坎，Linux 这边默认不给普通用户直接碰 USB 设备的权限，所以您不放开的话，OpenOCD 连 ST-Link 的门都摸不着。这是 WSL 路线比 Windows 多出来的一步，咱们绕不过它。

怎么放开，取决于您在哪一种 Linux 上。原生 Linux 的话，[装环境那一页](./01-environment-setup)带您写过 udev 规则（udev 是 Linux 的设备管理服务，设备插进来时它按规则文件决定给谁什么权限），权限已经永久放开了，您可以跳过去，直接看下面的烧录。WSL 的话得绕一道，因为 WSL 看不见 Windows 那边的 USB，您要把 ST-Link 从 Windows 侧透传（attach）进来，再跑一遍模板给的权限脚本。

透传这一步您在 Windows 的 PowerShell（管理员）里做。干活的工具叫 `usbipd`，咱们不用另外装，Windows 把它做进了系统里，作用是把插在 Windows 上的 USB 设备分给 WSL 用：

```powershell
# Windows PowerShell(管理员):把 ST-Link 透传进 WSL
usbipd wsl list
usbipd wsl attach --busid <BUSID>
```

`<BUSID>` 您换成 `usbipd wsl list` 列出来的、ST-Link 对应的那个 busid。然后您回到 WSL，跑模板自带的权限脚本，它找到设备的文件以后把权限放开：

```bash
# 回到 WSL,放开设备权限(模板里带的脚本)
cd /path/to/ST-Forge/project/0_template
./chmod_usb.sh
```

咱们要记牢，这一步的效果不持久。您每次重新插拔 ST-Link、或者 WSL 重启了，透传和权限脚本您都得重来一遍。[装环境那一页](./01-environment-setup)笔者就提过这个麻烦，您嫌折腾的话，走 Windows 原生的路线更省心。

透传完了，咱们确认设备真能看得见，咱们再动手烧录：

```bash
lsusb | grep -i ST-LINK
# 应该看到:Bus 001 Device XXX: ID 0483:3748 STMicroelectronics ST-LINK/V2
```

`lsusb` 列出的是系统里所有的 USB 设备，grep 帮咱们从里面筛出 ST-Link 的输出行。您看得见它，权限和透传就都对了。

接线咱们也复查一遍再烧。SWDIO、SWCLK、GND 三根线您接好（SWD 是 ST-Link 用来读写芯片的调试接口，就三根线的事），Blue Pill 上的 BOOT0 拨到 0（BOOT0 是一根决定芯片从哪儿启动的引脚，它接的是 0，芯片启动走的就是 Flash，咱们烧进去的固件才跑得起来），板子您供上电。

## make flash：一条命令写进去

权限通了、线也接好了，咱们就在 `build/` 目录里烧录：

```bash
make flash
```

`make flash` 展开其实就是一条 OpenOCD 命令，咱们看看它干了什么：

```bash
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg -c "program STM32F1.bin verify reset exit 0x08000000"
```

两个 `-f` 各指定一份用的配置，`interface/stlink.cfg` 说的是咱们用 ST-Link 当调试器，`target/stm32f1x.cfg` 说的是对面芯片属于 STM32F1 系列。后面引号里放的是操作指令，咱们逐个看：`program STM32F1.bin` 把固件写进 Flash，`verify` 写完了读回来逐字核对，`reset` 做的是复位，让芯片从头跑给咱们看，`exit` 干完了就退，`0x08000000` 是 Flash 的起始地址（链接脚本里 `FLASH` 的 `ORIGIN` 写的就是它），固件就从这个地址开始摆。烧录链路背后四步的原理，主线在[烧录链路与板上验收](../../00-foundations/05-golden-template/07-flash-and-verify)那页里给您讲得更展开，咱们这儿不再复述。

烧录成了，OpenOCD 的输出里应当有下面这几行。这是正常烧录的输出样式，笔者还没在 WSL 线里真烧过一回，您拿它对着您手里的输出看就行：

```output
Info : STLINK V2J14S0 (API v2) VID:PID 0483:3748
Info : Target voltage: 3.2V
** Programming Started **
** Programming Finished **
** Verify Started **
** Verified OK **
```

`Target voltage: 3.2V` 说明 ST-Link 从板子上读到了 3.3V 供电，接线是通的。您看到 `** Verified OK **`，固件就写进去了，芯片自动复位就跑起来了，PC13 的板载灯就该按上一页说的节奏一秒一闪了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们看 PC13 的板载灯和 OpenOCD 的读数就行）。
要观察什么：烧录完成后，咱们读 OpenOCD 打印的目标电压，再对着板子看灯的节奏。
预期现象：咱们应当读到 3.2V 上下，因为板子是 3.3V 的供电，调试器报回来的读数略有偏差。灯按亮一秒、灭一秒的节奏循环，跟上一页数的 1000 毫秒对得上。
手册依据：咱们查链接脚本 `STM32F103C8TX_FLASH.ld`，FLASH 的 ORIGIN 写的是 0x08000000。BOOT0 接 0 的时候，芯片就是从这里启动的，出处是 RM0008 的 3.4 节（Boot configuration）。RM0008 咱们之前没提过，它是 ST 给 STM32F103 写的参考手册。
记录：待填的模板，笔者还没在 WSL 线里烧录验证过。
:::

您想完全擦掉芯片里的固件，用的命令是 `make erase`，它走 OpenOCD 的 `stm32f1x mass_erase`，把整片的 Flash 清空。擦完灯就灭了，芯片里就空了。

## 烧录没成，按现象排查

烧录失败的报错花样不多，笔者把最常见的几种按现象给您排好，您遇到了对号入座就行。

您要是看到 `Error: libusb_open() failed with LIBUSB_ERROR_ACCESS` 或者 `Permission denied`，根因是 USB 的权限没放开，这是 Linux 路线上出现最多的失败。处理办法咱们上一节刚讲过，原生 Linux 您补写一遍 udev 规则，WSL 您跑一遍 `chmod_usb.sh`。

WSL 里 `lsusb` 压根看不见 ST-Link 的话，这回的根因在 Windows 侧，因为透传这一步您还没做，WSL2 本来就看不见 Windows 那边的 USB。这步您漏了，后面做什么都是白做，咱们回去把 `usbipd wsl attach` 补上，再跑一遍权限的脚本。

您要是看到 `Error: target not halted` 或者 `flash programming failed`，问题多半出在板子这边的接法和配置上。常见的根因有两个：一个是 BOOT0 没拨到 0 的位置（前面接线那一步您拨过它），另一个是程序把 SWD 的引脚占用了（您的固件要是把调试口两个脚改成了普通 IO，调试器就跟它搭不上话了）。咱们查 BOOT0 拨没拨到 0，还在失败的话，就在您传给 OpenOCD 的命令里加一个 `-c "adapter speed 1000"` 参数（模板的做法是在 `CMakeLists.txt` 的 `flash` 目标里加），把调试的时钟降到 1MHz 再试。

您最后还会遇到一种跟技术完全没关系的失败，它纯粹在耗您的时间：USB 线其实只是根充电线，里头没有数据线的走线。有些 Micro-USB 线厂家只接了电源两根线，ST-Link 插上去灯是亮的，电脑里却什么设备都不冒出来。您换一根能传数据的线，前面的报错说不定一下子就全消失了。

## 命令速查

这一页的命令笔者给您收成一张表，您往后回来查就快了：

| 干什么 | 命令 |
| --- | --- |
| 配置（Linux 不用带 -G） | `cmake ..` |
| 编译 | `make` |
| 增量重编 | 改完源码直接 `make` |
| 完全重来 | 删掉 `build/` 重新配置编译 |
| 看 ST-Link 在不在 | `lsusb \| grep -i ST-LINK` |
| 放开 USB 权限（WSL） | `./chmod_usb.sh` |
| 烧录 | `make flash` |
| 擦除 | `make erase` |
| 看 Flash/RAM 占用 | `arm-none-eabi-size --format=berkeley build/STM32F1.elf` |

固件这一版烧进去、灯闪起来了，您就把整趟流程全程走通了一遍。下一页[调试](./05-debugging)带您用 GDB 连到板子上，单步看程序在芯片里怎么跑，到那时您除了把固件写进去，还能看着它一层一层地执行。
